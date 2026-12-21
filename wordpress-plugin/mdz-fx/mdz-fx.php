<?php
/**
 * Plugin Name: MDZ FX (referential rates)
 * Description: Cached ARS->USD / ARS->BRL referential rates (dolarapi.com) for the VikRentCar payment step override.
 * Version:     1.0.0
 * Author:      MDZ Rent a Car
 */
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * ARS per 1 unit of $cur ('USD' | 'BRL'), "venta" of the official rate, or 0 if unavailable.
 * Cached 6h in a transient; failures cached 30 min so a down API does not slow every page.
 */
function mdz_fx_ars_per( $cur ) {
	$cur  = strtoupper( (string) $cur );
	$urls = array(
		'USD' => 'https://dolarapi.com/v1/dolares/oficial',
		'BRL' => 'https://dolarapi.com/v1/cotizaciones/brl',
	);
	if ( ! isset( $urls[ $cur ] ) ) {
		return 0.0;
	}
	$key    = 'mdz_fx_ars_' . strtolower( $cur );
	$cached = get_transient( $key );
	if ( false !== $cached ) {
		return (float) $cached;
	}
	$rate = 0.0;
	$res  = wp_remote_get( $urls[ $cur ], array( 'timeout' => 4 ) );
	if ( ! is_wp_error( $res ) && 200 === (int) wp_remote_retrieve_response_code( $res ) ) {
		$data = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( is_array( $data ) && isset( $data['venta'] ) && is_numeric( $data['venta'] ) ) {
			$rate = (float) $data['venta'];
		}
	}
	if ( $rate > 0 ) {
		set_transient( $key, $rate, 6 * HOUR_IN_SECONDS );
		update_option( $key . '_last', array( 'rate' => $rate, 'time' => time() ), false );
	} else {
		// fallback: last good value if younger than 3 days, else hide (0)
		$last = get_option( $key . '_last' );
		if ( is_array( $last ) && ! empty( $last['rate'] ) && ( time() - (int) $last['time'] ) < 3 * DAY_IN_SECONDS ) {
			$rate = (float) $last['rate'];
		}
		set_transient( $key, $rate, 30 * MINUTE_IN_SECONDS );
	}
	return $rate;
}

/** Convert an ARS amount; returns 0 when no rate. */
function mdz_fx_from_ars( $ars, $cur ) {
	$r = mdz_fx_ars_per( $cur );
	return ( $r > 0 && $ars > 0 ) ? (float) $ars / $r : 0.0;
}
