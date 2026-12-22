<?php
/**
 * Plugin Name: MDZ FX (un solo dólar)
 * Description: El dólar de toda la web es el de precios de Andes (lo manda andes-sync). Lo usan el paso de pago, el conversor de moneda de VikRentCar y el PayPal en USD; muestra el aviso de precio en dólares para retiros lejanos.
 * Version:     1.1.0
 * Author:      MDZ Rent a Car
 *
 * v1.1.0: un solo dólar en toda la web (Andes v273).
 *         - mdz_fx_ars_per('USD') = el dólar de Andes (opción `andes_sync_pricing_fx`
 *           que escribe andes-sync 1.19.0). Si Andes todavía no mandó nada, el
 *           blue de venta de dolarapi.com (antes: oficial).
 *         - BRL cruzado: dólar de Andes × (real oficial / dólar oficial).
 *         - Conversor de moneda de VikRentCar (hook vikrentcar_get_conversion_rate):
 *           ARS→USD con el dólar de Andes y las demás monedas cruzadas por el dólar.
 *         - Aviso en la búsqueda, los extras y el paso de pago cuando el retiro es
 *           en más de N días (lo prende y apaga Andes).
 * v1.0.0: ARS→USD/BRL oficial de dolarapi.com para el override del paso de pago.
 */
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'MDZ_FX_ANDES_OPTION', 'andes_sync_pricing_fx' );

/**
 * Lo que mandó Andes (dólar y aviso), o null.
 *
 * @return array|null ['rate' => float, 'notice_enabled' => bool, 'notice_days' => int, 'updated_at' => int]
 */
function mdz_fx_andes() {
	$v = get_option( MDZ_FX_ANDES_OPTION );
	if ( ! is_array( $v ) || empty( $v['rate'] ) || ! is_numeric( $v['rate'] ) || (float) $v['rate'] <= 0 ) {
		return null;
	}
	return array(
		'rate'           => (float) $v['rate'],
		'notice_enabled' => ! empty( $v['notice_enabled'] ),
		'notice_days'    => isset( $v['notice_days'] ) ? max( 1, (int) $v['notice_days'] ) : 30,
		'updated_at'     => isset( $v['updated_at'] ) ? (int) $v['updated_at'] : 0,
	);
}

/**
 * Venta de una cotización de dolarapi.com en pesos, o 0. En caché 6 h; si la
 * API falla, el último valor bueno de hasta 3 días (y 30 min de caché del fallo
 * para no frenar cada página).
 */
function mdz_fx_dolarapi( $key ) {
	$urls = array(
		'usd_blue'    => 'https://dolarapi.com/v1/dolares/blue',
		'usd_oficial' => 'https://dolarapi.com/v1/dolares/oficial',
		'brl'         => 'https://dolarapi.com/v1/cotizaciones/brl',
	);
	if ( ! isset( $urls[ $key ] ) ) {
		return 0.0;
	}
	$tkey   = 'mdz_fx_api_' . $key;
	$cached = get_transient( $tkey );
	if ( false !== $cached ) {
		return (float) $cached;
	}
	$rate = 0.0;
	$res  = wp_remote_get( $urls[ $key ], array( 'timeout' => 4 ) );
	if ( ! is_wp_error( $res ) && 200 === (int) wp_remote_retrieve_response_code( $res ) ) {
		$data = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( is_array( $data ) && isset( $data['venta'] ) && is_numeric( $data['venta'] ) ) {
			$rate = (float) $data['venta'];
		}
	}
	if ( $rate > 0 ) {
		set_transient( $tkey, $rate, 6 * HOUR_IN_SECONDS );
		update_option( $tkey . '_last', array( 'rate' => $rate, 'time' => time() ), false );
	} else {
		$last = get_option( $tkey . '_last' );
		if ( is_array( $last ) && ! empty( $last['rate'] ) && ( time() - (int) $last['time'] ) < 3 * DAY_IN_SECONDS ) {
			$rate = (float) $last['rate'];
		}
		set_transient( $tkey, $rate, 30 * MINUTE_IN_SECONDS );
	}
	return $rate;
}

/**
 * Pesos por 1 unidad de $cur ('USD' | 'BRL'), o 0 si no hay cotización.
 * USD: el dólar de Andes; si no hay, el blue de venta de dolarapi.com.
 */
function mdz_fx_ars_per( $cur ) {
	$cur = strtoupper( (string) $cur );
	if ( 'USD' === $cur ) {
		$andes = mdz_fx_andes();
		return $andes ? $andes['rate'] : mdz_fx_dolarapi( 'usd_blue' );
	}
	if ( 'BRL' === $cur ) {
		$usd = mdz_fx_ars_per( 'USD' );
		$brl = mdz_fx_dolarapi( 'brl' );
		$ofi = mdz_fx_dolarapi( 'usd_oficial' );
		// Cruzado por el dólar: así el real sigue al mismo dólar que el resto de la web.
		return ( $usd > 0 && $brl > 0 && $ofi > 0 ) ? $usd * $brl / $ofi : 0.0;
	}
	return 0.0;
}

/** De dónde sale el dólar de la web: 'andes' | 'dolarapi-blue' | 'none'. */
function mdz_fx_usd_source() {
	if ( mdz_fx_andes() ) {
		return 'andes';
	}
	return mdz_fx_dolarapi( 'usd_blue' ) > 0 ? 'dolarapi-blue' : 'none';
}

/** Convierte pesos; 0 si no hay cotización. */
function mdz_fx_from_ars( $ars, $cur ) {
	$r = mdz_fx_ars_per( $cur );
	return ( $r > 0 && $ars > 0 ) ? (float) $ars / $r : 0.0;
}

/* -------------------------------------------------------------------------
 * Conversor de moneda de VikRentCar (módulo del encabezado)
 * ---------------------------------------------------------------------- */

/**
 * Evento onGetConversionRateVikRentCar de VikRentCar (VrcCurrencyConverter::getConversionRate,
 * antes que la caché de la sesión y que el proveedor). Devuelve cuánto vale 1 peso
 * en la otra moneda. null = que VikRentCar siga con lo suyo.
 */
function mdz_fx_vrc_conversion_rate( $ret, $from = '', $to = '' ) {
	static $busy = false;
	if ( null !== $ret || $busy ) {
		return $ret;
	}
	$from = strtoupper( (string) $from );
	$to   = strtoupper( (string) $to );
	if ( 'ARS' !== $from || '' === $to || 'ARS' === $to ) {
		return $ret;
	}
	$ars_usd = mdz_fx_ars_per( 'USD' );
	if ( $ars_usd <= 0 ) {
		return $ret;
	}
	if ( 'USD' === $to ) {
		return (float) ( 1 / $ars_usd );
	}
	// Otras monedas: pesos → dólares con el dólar de la web y dólares → moneda con el proveedor de VikRentCar.
	if ( ! class_exists( 'VrcCurrencyConverter' ) ) {
		return $ret;
	}
	$busy = true;
	try {
		$conv   = new VrcCurrencyConverter( 'USD', $to, array( 1 ), array() );
		$usd_to = $conv->getConversionRate();
	} catch ( Throwable $e ) {
		$usd_to = false;
	}
	$busy = false;
	if ( ! is_numeric( $usd_to ) || (float) $usd_to <= 0 ) {
		return $ret;
	}
	return (float) $usd_to / $ars_usd;
}
add_filter( 'vikrentcar_get_conversion_rate', 'mdz_fx_vrc_conversion_rate', 10, 3 );

/* -------------------------------------------------------------------------
 * Aviso de precio en dólares para retiros lejanos
 * ---------------------------------------------------------------------- */

/** Pasos de la reserva donde va el aviso: búsqueda, extras y paso de pago. */
function mdz_fx_booking_step() {
	foreach ( array( 'task', 'view' ) as $k ) {
		if ( isset( $_REQUEST[ $k ] ) ) {
			$v = sanitize_key( wp_unslash( $_REQUEST[ $k ] ) );
			if ( in_array( $v, array( 'search', 'showprc', 'oconfirm' ), true ) ) {
				return $v;
			}
		}
	}
	return '';
}

/**
 * Retiro de la reserva en curso, en el mismo formato que VikRentCar (hora de
 * pared como Unix), o 0.
 */
function mdz_fx_pickup_ts() {
	if ( isset( $_REQUEST['pickup'] ) && is_numeric( $_REQUEST['pickup'] ) && (int) $_REQUEST['pickup'] > 0 ) {
		return (int) $_REQUEST['pickup'];
	}
	if ( isset( $_REQUEST['pickupdate'] ) && class_exists( 'VikRentCar' ) && method_exists( 'VikRentCar', 'getDateTimestamp' ) ) {
		$date = sanitize_text_field( wp_unslash( $_REQUEST['pickupdate'] ) );
		$h    = isset( $_REQUEST['pickuph'] ) ? (int) $_REQUEST['pickuph'] : 0;
		$m    = isset( $_REQUEST['pickupm'] ) ? (int) $_REQUEST['pickupm'] : 0;
		return (int) VikRentCar::getDateTimestamp( $date, $h, $m );
	}
	return 0;
}

/**
 * Días enteros desde hoy (hora de Mendoza) hasta el retiro, como cuenta
 * VikRentCar la anticipación. $now_local = hora de pared de WordPress como Unix.
 */
function mdz_fx_days_until( $pickup_ts, $now_local ) {
	$midnight = (int) ( floor( $now_local / DAY_IN_SECONDS ) * DAY_IN_SECONDS );
	return (int) floor( ( $pickup_ts - $midnight ) / DAY_IN_SECONDS );
}

/** Textos del aviso por idioma; %1$s = días, %2$s = dólar. */
function mdz_fx_notice_texts( $days, $rate ) {
	$dec = ( abs( $rate - round( $rate ) ) < 0.005 ) ? 0 : 2;
	$es  = number_format( $rate, $dec, ',', '.' );
	$en  = number_format( $rate, $dec, '.', ',' );
	return array(
		'es' => sprintf( 'Reservás con más de %1$d días de anticipación: el precio de este alquiler está fijado en dólares. Los pesos que ves usan el dólar de hoy ($ %2$s) y el monto final en pesos depende de la cotización del día en que pagues el total.', $days, $es ),
		'en' => sprintf( 'You are booking more than %1$d days ahead: this rental is priced in US dollars. Peso amounts use today\'s rate (ARS %2$s per USD) and the final amount in pesos depends on the exchange rate on the day you pay the total.', $days, $en ),
		'pt' => sprintf( 'Você está reservando com mais de %1$d dias de antecedência: o preço deste aluguel é fixado em dólares. Os valores em pesos usam a cotação de hoje (ARS %2$s por USD) e o valor final em pesos depende da cotação do dia em que você pagar o total.', $days, $es ),
	);
}

/** Lo imprime en el pie y lo ubica con JS debajo de la barra de pasos de VikRentCar. */
function mdz_fx_render_notice() {
	if ( is_admin() || '' === mdz_fx_booking_step() ) {
		return;
	}
	$andes = mdz_fx_andes();
	if ( ! $andes || ! $andes['notice_enabled'] ) {
		return;
	}
	$pickup = mdz_fx_pickup_ts();
	if ( $pickup <= 0 || mdz_fx_days_until( $pickup, (int) current_time( 'timestamp' ) ) <= $andes['notice_days'] ) {
		return;
	}
	$texts = mdz_fx_notice_texts( $andes['notice_days'], $andes['rate'] );
	?>
<script id="mdz-fx-notice" data-no-optimize="1" data-no-defer="1" data-cfasync="false">(function(){
 var T = <?php echo wp_json_encode( $texts ); ?>;
 function run(){
  if (document.querySelector('.mdz-fx-notice')) return;
  var L = (document.documentElement.lang || 'es').slice(0, 2); if (!T[L]) L = 'es';
  var box = document.createElement('div');
  box.className = 'mdz-fx-notice'; box.setAttribute('role', 'note'); box.textContent = T[L];
  box.style.cssText = 'margin:12px 0;padding:12px 16px;border-left:4px solid #d97706;border-radius:8px;background:#fffbeb;color:#78350f;font-size:14px;line-height:1.45';
  var bar = document.querySelector('.vrcstepsbarcont');
  if (bar && bar.parentNode) { bar.parentNode.insertBefore(box, bar.nextSibling); return; }
  var alt = document.querySelector('.vrc-search-results-block, .vrc-showprc-form, .vrc-oconfirm-maincnt, .vrcinfocarcontainer');
  if (alt && alt.parentNode) alt.parentNode.insertBefore(box, alt);
 }
 if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();</script>
	<?php
}
add_action( 'wp_footer', 'mdz_fx_render_notice', 20 );
