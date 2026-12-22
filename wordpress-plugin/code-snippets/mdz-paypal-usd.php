/**
 * MDZ — PayPal Checkout en USD (dólar de la web)
 *
 * v2 (Andes v273, 22/12/2026): un solo dólar en toda la web. La cotización sale
 * de mdz-fx (el dólar de precios de Andes que manda andes-sync); si mdz-fx no
 * está activo, el oficial de venta de dolarapi.com como antes. Los textos para
 * el cliente ya no dicen «oficial».
 *
 * Snippet de Code Snippets para mdzrentacar.com / VikRentCar.
 * No edita archivos del plugin. Solo afecta al driver paypal_checkout
 * (clase VikRentCarPayPalCheckoutPayment, hook suffix: paypalcheckout).
 *
 * Aprobado por Gastón el 14/11/2026 (BT #31739). MDZ-SEC avisado.
 */

if (!defined('ABSPATH')) {
	return;
}

if (!class_exists('MDZ_VRC_PayPal_USD', false)) {

	class MDZ_VRC_PayPal_USD
	{
		const API_URL          = 'https://dolarapi.com/v1/dolares/oficial';
		const TRANSIENT_KEY    = 'mdz_vrc_paypal_usd_oficial_rate';
		const FALLBACK_OPTION  = 'mdz_vrc_paypal_usd_oficial_rate_fallback';
		const TXN_OPTION_PREFIX = 'mdz_vrc_paypal_usd_txn_';
		const CACHE_TTL        = 3600; // 1 hora
		const RATE_MIN         = 1.0;
		const RATE_MAX         = 10000000.0;
		const USD_TOLERANCE    = 0.02;

		/** Campos de monto que usa (o puede usar) el driver al iniciar el cobro. */
		protected static $amount_fields = array(
			'total_to_pay',
			'order_total',
			'net_price',
			'tax',
			'total_net_price',
			'total_tax',
		);

		/**
		 * do_action(hook, array(&$payment)) — un solo argumento: array con el objeto.
		 *
		 * @param array $args
		 * @return void
		 */
		public static function before_begin($args)
		{
			$payment = self::payment_from_args($args);
			if (!$payment) {
				return;
			}

			$currency = strtoupper(trim((string) $payment->get('transaction_currency', '')));
			if ($currency !== '' && $currency !== 'ARS') {
				return;
			}

			$rate = self::get_rate();
			if (!$rate) {
				$payment->set('mdz_paypal_usd_abort', self::message('no_rate', $payment));
				self::log('No hay cotización del dólar; se oculta PayPal Checkout.');
				return;
			}

			$ars_total = (float) $payment->get('total_to_pay', 0);
			if ($ars_total <= 0) {
				$ars_total = (float) $payment->get('order_total', 0);
			}
			if ($ars_total <= 0) {
				$payment->set('mdz_paypal_usd_abort', self::message('no_amount', $payment));
				self::log('Monto a cobrar inválido; se oculta PayPal Checkout.');
				return;
			}

			$usd_total = self::ars_to_usd($ars_total, $rate['rate']);
			if ($usd_total < 0.01) {
				$payment->set('mdz_paypal_usd_abort', self::message('no_amount', $payment));
				self::log('El monto convertido a USD es menor a 0.01; se oculta PayPal Checkout.');
				return;
			}

			foreach (self::$amount_fields as $field) {
				$raw = $payment->get($field, null);
				if ($raw === null || $raw === '') {
					continue;
				}
				$payment->set($field, self::ars_to_usd((float) $raw, $rate['rate']));
			}

			$payment->set('transaction_currency', 'USD');
			$payment->set('currency_symb', 'USD');
			$payment->set('mdz_paypal_usd_converted', 1);
			$payment->set('mdz_paypal_usd_note', self::message('note', $payment, array(
				'rate' => $rate['rate'],
				'usd'  => $usd_total,
				'ars'  => $ars_total,
			)));

			$sid = (string) $payment->get('sid', '');
			$txn = array(
				'sid'            => $sid,
				'ts'             => (string) $payment->get('ts', ''),
				'order_id'       => (int) $payment->get('id', 0),
				'ars_amount'     => round($ars_total, 2),
				'usd_amount'     => $usd_total,
				'rate'           => (float) $rate['rate'],
				'rate_source'    => isset($rate['source']) ? $rate['source'] : '',
				'rate_fecha'     => isset($rate['fecha_actualizacion']) ? $rate['fecha_actualizacion'] : '',
				'stored_at'      => time(),
				'currency'       => 'USD',
			);
			$payment->set('mdz_paypal_usd_txn', $txn);
			self::store_txn($sid, $txn);
		}

		/**
		 * do_action_ref_array(hook, array(&$payment, &$html))
		 *
		 * @param object $payment
		 * @param string $html
		 * @return void
		 */
		public static function after_begin(&$payment, &$html)
		{
			if (!is_object($payment) || !method_exists($payment, 'get')) {
				return;
			}

			$abort = $payment->get('mdz_paypal_usd_abort', '');
			if (!empty($abort)) {
				$html = '<div class="mdz-paypal-usd-unavailable" style="padding:12px 0;"><p>' . esc_html($abort) . '</p></div>';
				return;
			}

			if ((int) $payment->get('mdz_paypal_usd_converted', 0) !== 1) {
				return;
			}

			$note = (string) $payment->get('mdz_paypal_usd_note', '');
			if ($note !== '') {
				$html = '<p class="mdz-paypal-usd-note" style="margin-bottom:12px;">' . esc_html($note) . '</p>' . $html;
			}
		}

		/**
		 * do_action_ref_array(hook, array(&$payment, &$status, &$response))
		 *
		 * El driver compara currency_code con VikRentCar::getCurrencyCodePp() (ARS, sin filtro)
		 * y rechaza el cobro en USD con "Invalid payment currency." antes de este hook.
		 * Acá revalidamos el pedido de PayPal, marcamos verified y devolvemos tot_paid en ARS.
		 * No seteamos $response: el hook global de VikRentCar lo arma después a partir de $status.
		 *
		 * @param object         $payment
		 * @param JPaymentStatus $status
		 * @param mixed          $response
		 * @return void
		 */
		public static function after_validate(&$payment, &$status, &$response)
		{
			if (!is_object($payment) || !is_object($status)) {
				return;
			}
			if (!method_exists($status, 'isVerified') || !method_exists($status, 'paid') || !method_exists($status, 'verified')) {
				return;
			}

			// Si el driver ya lo dio por válido, la moneda coincidió con la del sitio (ARS). No tocar.
			if ($status->isVerified()) {
				return;
			}

			$paypal_order = self::fetch_paypal_order($payment);
			if (!$paypal_order) {
				$paypal_order = self::parse_order_from_log($status);
			}
			if (!$paypal_order) {
				if (method_exists($status, 'appendLog')) {
					$status->appendLog('MDZ PayPal USD: no se pudo revalidar el pedido de PayPal (USD). Revisar manualmente en PayPal si el cobro se capturó.');
				}
				return;
			}

			if (empty($paypal_order['completed']) || strtoupper($paypal_order['currency']) !== 'USD' || $paypal_order['amount'] <= 0) {
				return;
			}

			$sid = (string) $payment->get('sid', '');
			$txn = self::load_txn($sid);
			$rate_value = ($txn && !empty($txn['rate'])) ? (float) $txn['rate'] : 0.0;
			if ($rate_value <= 0) {
				$live = self::get_rate();
				$rate_value = $live ? (float) $live['rate'] : 0.0;
			}
			if ($rate_value <= 0) {
				if (method_exists($status, 'appendLog')) {
					$status->appendLog('MDZ PayPal USD: pago en USD confirmado por PayPal, pero no hay cotización para registrar el monto en ARS. Revisar manualmente.');
				}
				return;
			}

			$usd_paid = round((float) $paypal_order['amount'], 2);
			$ars_paid = null;

			if ($txn && abs($usd_paid - (float) $txn['usd_amount']) <= self::USD_TOLERANCE) {
				// Usar el ARS original evitó diferencias de redondeo vs. el total de la reserva.
				$ars_paid = round((float) $txn['ars_amount'], 2);
			} else {
				$converted = self::usd_to_ars($usd_paid, $rate_value);
				$expected  = self::expected_ars($payment);
				if ($expected > 0 && abs($converted - $expected) <= max(1.0, $rate_value * self::USD_TOLERANCE)) {
					$ars_paid = $expected;
				} else {
					$ars_paid = $converted;
				}
			}

			$status->paid($ars_paid);
			$status->verified(true);

			if (method_exists($status, 'appendLog')) {
				$line = sprintf(
					'MDZ PayPal USD: cobro validado. PayPal %s USD %s. Registrado en la reserva: ARS %s (dólar %s, sid %s).',
					$paypal_order['currency'],
					number_format($usd_paid, 2, '.', ''),
					number_format($ars_paid, 2, '.', ''),
					number_format($rate_value, 2, '.', ''),
					$sid
				);
				$status->appendLog($line);
			}

			if (is_array($txn)) {
				$txn['validated_at']    = time();
				$txn['paypal_usd_paid'] = $usd_paid;
				$txn['ars_recorded']    = $ars_paid;
				$txn['paypal_order_id'] = isset($paypal_order['id']) ? $paypal_order['id'] : '';
				self::store_txn($sid, $txn);
			}
		}

		/**
		 * Cotización: la de mdz-fx (dólar de la web); sin mdz-fx, oficial venta con transient ~1 h y option de respaldo.
		 *
		 * @return array|false {rate, source, compra, venta, fecha_actualizacion, fetched_at}
		 */
		public static function get_rate()
		{
			// Un solo dólar en toda la web (v2): el de mdz-fx (Andes), sin caché propia.
			if (function_exists('mdz_fx_ars_per')) {
				$web = (float) mdz_fx_ars_per('USD');
				if ($web >= self::RATE_MIN && $web <= self::RATE_MAX) {
					$filtered = self::filter_rate(array(
						'rate'                => $web,
						'venta'               => $web,
						'compra'              => null,
						'fecha_actualizacion' => function_exists('wp_date') ? wp_date('c') : date('c'),
						'casa'                => function_exists('mdz_fx_usd_source') ? mdz_fx_usd_source() : 'mdz-fx',
						'fetched_at'          => time(),
						'source'              => 'mdz-fx',
					));
					return $filtered ? $filtered : false;
				}
			}

			if (function_exists('get_transient')) {
				$cached = get_transient(self::TRANSIENT_KEY);
				if (is_array($cached) && self::is_valid_rate($cached)) {
					$cached['source'] = 'cache';
					$filtered = self::filter_rate($cached);
					return $filtered ? $filtered : false;
				}
			}

			$fresh = self::fetch_rate_from_api();
			if ($fresh) {
				$fresh['source'] = 'api';
				if (function_exists('set_transient')) {
					set_transient(self::TRANSIENT_KEY, $fresh, self::CACHE_TTL);
				}
				if (function_exists('update_option')) {
					update_option(self::FALLBACK_OPTION, $fresh, false);
				}
				$filtered = self::filter_rate($fresh);
				return $filtered ? $filtered : false;
			}

			$fallback = function_exists('get_option') ? get_option(self::FALLBACK_OPTION) : false;
			if (is_array($fallback) && self::is_valid_rate($fallback)) {
				$fallback['source'] = 'fallback';
				self::log('API de dólar oficial no disponible; se usa la última cotización guardada (' . (isset($fallback['fecha_actualizacion']) ? $fallback['fecha_actualizacion'] : 's/f') . ').');
				$filtered = self::filter_rate($fallback);
				return $filtered ? $filtered : false;
			}

			return false;
		}

		/**
		 * @param array $rate
		 * @return array|false
		 */
		protected static function filter_rate($rate)
		{
			if (function_exists('apply_filters')) {
				$rate = apply_filters('mdz_vrc_paypal_usd_rate', $rate);
			}
			return self::is_valid_rate($rate) ? $rate : false;
		}

		/**
		 * @return array|false
		 */
		protected static function fetch_rate_from_api()
		{
			if (!function_exists('wp_remote_get')) {
				return false;
			}

			$response = wp_remote_get(self::API_URL, array(
				'timeout'     => 6,
				'sslverify'   => true,
				'headers'     => array('Accept' => 'application/json'),
				'user-agent'  => 'MDZRentACar-PayPalUSD/1.0',
			));

			if (is_wp_error($response)) {
				self::log('Error al pedir dolarapi.com: ' . $response->get_error_message());
				return false;
			}

			$code = (int) wp_remote_retrieve_response_code($response);
			if ($code !== 200) {
				self::log('dolarapi.com respondió HTTP ' . $code);
				return false;
			}

			$data = json_decode(wp_remote_retrieve_body($response), true);
			if (!is_array($data) || !isset($data['venta']) || !is_numeric($data['venta'])) {
				self::log('Respuesta inesperada de dolarapi.com.');
				return false;
			}

			$venta = (float) $data['venta'];
			if ($venta < self::RATE_MIN || $venta > self::RATE_MAX) {
				self::log('Cotización venta fuera de rango: ' . $venta);
				return false;
			}

			return array(
				'rate'                 => $venta,
				'venta'                => $venta,
				'compra'               => (isset($data['compra']) && is_numeric($data['compra'])) ? (float) $data['compra'] : null,
				'fecha_actualizacion'  => isset($data['fechaActualizacion']) ? (string) $data['fechaActualizacion'] : '',
				'casa'                 => isset($data['casa']) ? (string) $data['casa'] : 'oficial',
				'fetched_at'           => time(),
			);
		}

		/**
		 * @param mixed $rate
		 * @return bool
		 */
		protected static function is_valid_rate($rate)
		{
			if (!is_array($rate) || !isset($rate['rate']) || !is_numeric($rate['rate'])) {
				return false;
			}
			$value = (float) $rate['rate'];
			return ($value >= self::RATE_MIN && $value <= self::RATE_MAX);
		}

		/**
		 * @param float $ars
		 * @param float $rate
		 * @return float
		 */
		public static function ars_to_usd($ars, $rate)
		{
			if ($rate <= 0) {
				return 0.0;
			}
			return (float) number_format(((float) $ars) / (float) $rate, 2, '.', '');
		}

		/**
		 * @param float $usd
		 * @param float $rate
		 * @return float
		 */
		public static function usd_to_ars($usd, $rate)
		{
			return (float) number_format(((float) $usd) * (float) $rate, 2, '.', '');
		}

		/**
		 * Monto ARS que la reserva debería registrar como cobrado.
		 *
		 * @param object $payment
		 * @return float
		 */
		protected static function expected_ars($payment)
		{
			$payable = (float) $payment->get('payable', 0);
			if ($payable > 0) {
				return round($payable, 2);
			}
			$total = (float) $payment->get('order_total', 0);
			$paid  = (float) $payment->get('totpaid', 0);
			$due   = $total - $paid;
			return round($due > 0 ? $due : $total, 2);
		}

		/**
		 * Relee el pedido en PayPal (live o sandbox) con las credenciales del driver.
		 *
		 * @param object $payment
		 * @return array|false {id, completed, currency, amount}
		 */
		protected static function fetch_paypal_order($payment)
		{
			if (!function_exists('wp_remote_get') || !method_exists($payment, 'getParam')) {
				return false;
			}

			$payment_id = '';
			if (function_exists('sanitize_text_field')) {
				$payment_id = isset($_REQUEST['payment_id']) ? sanitize_text_field(wp_unslash($_REQUEST['payment_id'])) : '';
			} elseif (isset($_REQUEST['payment_id'])) {
				$payment_id = preg_replace('/[^A-Za-z0-9\-_+]/', '', (string) $_REQUEST['payment_id']);
			}
			if ($payment_id === '') {
				return false;
			}

			$env = $payment->getParam('environment', 'live');
			if ($env === 'live') {
				$base   = 'https://api.paypal.com';
				$cid    = (string) $payment->getParam('client_id');
				$secret = (string) $payment->getParam('client_secret');
			} else {
				$base   = 'https://api.sandbox.paypal.com';
				$cid    = (string) $payment->getParam('client_id_test');
				$secret = (string) $payment->getParam('client_secret_test');
			}
			if ($cid === '' || $secret === '') {
				self::log('Faltan credenciales de PayPal para revalidar el pedido.');
				return false;
			}

			$response = wp_remote_get($base . '/v2/checkout/orders/' . rawurlencode($payment_id), array(
				'timeout'   => 10,
				'sslverify' => true,
				'headers'   => array(
					'Content-Type'  => 'application/json',
					'Authorization' => 'Basic ' . base64_encode($cid . ':' . $secret),
				),
			));

			if (is_wp_error($response) || (int) wp_remote_retrieve_response_code($response) !== 200) {
				$code = is_wp_error($response) ? $response->get_error_message() : wp_remote_retrieve_response_code($response);
				self::log('No se pudo leer el pedido de PayPal: ' . $code);
				return false;
			}

			$order = json_decode(wp_remote_retrieve_body($response));
			return self::extract_paypal_totals($order);
		}

		/**
		 * @param object|null $order
		 * @return array|false
		 */
		protected static function extract_paypal_totals($order)
		{
			if (!is_object($order) || empty($order->status) || empty($order->purchase_units) || !is_array($order->purchase_units)) {
				return false;
			}

			$tot  = 0.0;
			$curr = '';
			foreach ($order->purchase_units as $unit) {
				if (!isset($unit->amount->currency_code) || !isset($unit->amount->value)) {
					continue;
				}
				$code = strtoupper((string) $unit->amount->currency_code);
				if ($curr === '') {
					$curr = $code;
				}
				if ($code !== $curr) {
					continue;
				}
				$tot += (float) $unit->amount->value;
			}

			return array(
				'id'        => isset($order->id) ? (string) $order->id : '',
				'completed' => (strtoupper((string) $order->status) === 'COMPLETED'),
				'currency'  => $curr,
				'amount'    => $tot,
			);
		}

		/**
		 * Último recurso si falló el re-fetch: el driver dejó un print_r del pedido en el log.
		 *
		 * @param object $status
		 * @return array|false
		 */
		protected static function parse_order_from_log($status)
		{
			// JPaymentStatus expone $log vía __get, pero no tiene __isset.
			$log = (string) $status->log;
			if ($log === '' || stripos($log, 'Invalid payment currency') === false) {
				return false;
			}
			if (!preg_match('/\bCOMPLETED\b/', $log)) {
				return false;
			}
			if (!preg_match('/currency_code(?:["\']\s*)?(?:=>|:)\s*["\']?USD\b/i', $log)) {
				return false;
			}
			$amount = 0.0;
			if (preg_match('/\bvalue(?:["\']\s*)?(?:=>|:)\s*["\']?(\d+(?:\.\d+)?)/i', $log, $m)) {
				$amount = (float) $m[1];
			}
			if ($amount <= 0) {
				return false;
			}
			$id = '';
			if (preg_match('/\b\[id\]\s*=>\s*(\S+)/', $log, $m)) {
				$id = trim($m[1]);
			}
			return array(
				'id'        => $id,
				'completed' => true,
				'currency'  => 'USD',
				'amount'    => $amount,
			);
		}

		/**
		 * @param string $sid
		 * @param array  $txn
		 * @return void
		 */
		protected static function store_txn($sid, $txn)
		{
			$sid = preg_replace('/[^A-Za-z0-9_\-]/', '', (string) $sid);
			if ($sid === '' || !function_exists('update_option')) {
				return;
			}
			update_option(self::TXN_OPTION_PREFIX . $sid, $txn, false);
		}

		/**
		 * @param string $sid
		 * @return array|false
		 */
		protected static function load_txn($sid)
		{
			$sid = preg_replace('/[^A-Za-z0-9_\-]/', '', (string) $sid);
			if ($sid === '' || !function_exists('get_option')) {
				return false;
			}
			$txn = get_option(self::TXN_OPTION_PREFIX . $sid);
			return is_array($txn) ? $txn : false;
		}

		/**
		 * @param mixed $args
		 * @return object|null
		 */
		protected static function payment_from_args($args)
		{
			$payment = null;
			if (is_array($args) && isset($args[0]) && is_object($args[0])) {
				$payment = $args[0];
			} elseif (is_object($args)) {
				$payment = $args;
			}
			if (!$payment || !method_exists($payment, 'get') || !method_exists($payment, 'set')) {
				return null;
			}
			if (method_exists($payment, 'isDriver') && !$payment->isDriver('paypalcheckout')) {
				return null;
			}
			return $payment;
		}

		/**
		 * @param string $key
		 * @param object $payment
		 * @param array  $data
		 * @return string
		 */
		protected static function message($key, $payment, $data = array())
		{
			$lang = '';
			if (is_object($payment) && method_exists($payment, 'get')) {
				$lang = strtolower((string) $payment->get('lang', ''));
			}
			if ($lang === '' && function_exists('get_locale')) {
				$lang = strtolower((string) get_locale());
			}

			$is_en = (strpos($lang, 'en') === 0);
			$is_pt = (strpos($lang, 'pt') === 0);

			if ($key === 'no_rate') {
				if ($is_en) {
					return 'PayPal is temporarily unavailable because we could not get the US dollar rate. Please choose another payment method or try again in a few minutes.';
				}
				if ($is_pt) {
					return 'O PayPal está temporariamente indisponível porque não foi possível obter a cotação do dólar. Escolha outro meio de pagamento ou tente novamente em alguns minutos.';
				}
				return 'PayPal no está disponible en este momento porque no pudimos obtener la cotización del dólar. Por favor, elegí otro medio de pago o intentá de nuevo en unos minutos.';
			}

			if ($key === 'no_amount') {
				if ($is_en) {
					return 'PayPal is temporarily unavailable. Please choose another payment method.';
				}
				if ($is_pt) {
					return 'O PayPal está temporariamente indisponível. Escolha outro meio de pagamento.';
				}
				return 'PayPal no está disponible en este momento. Por favor, elegí otro medio de pago.';
			}

			$rate = isset($data['rate']) ? (float) $data['rate'] : 0;
			$usd  = isset($data['usd']) ? (float) $data['usd'] : 0;
			$rate_fmt = number_format($rate, 2, ',', '.');
			$usd_fmt  = number_format($usd, 2, ',', '.');
			if ($is_en) {
				return sprintf('The charge is made in US dollars (USD) at our rate of ARS %s per dollar. Amount charged: USD %s.', $rate_fmt, $usd_fmt);
			}
			if ($is_pt) {
				return sprintf('A cobrança é feita em dólares (USD) pela nossa cotação de ARS %s por dólar. Valor cobrado: USD %s.', $rate_fmt, $usd_fmt);
			}
			return sprintf('El cobro se realiza en dólares (USD) a nuestro tipo de cambio de ARS %s por dólar. Monto a cobrar: USD %s.', $rate_fmt, $usd_fmt);
		}

		/**
		 * @param string $message
		 * @return void
		 */
		protected static function log($message)
		{
			if (function_exists('error_log')) {
				error_log('MDZ PayPal USD: ' . $message);
			}
		}
	}
}

if (!defined('MDZ_VRC_PAYPAL_USD_LOADED') && function_exists('add_action')) {
	define('MDZ_VRC_PAYPAL_USD_LOADED', true);

	// Hooks del driver (getDriverHook): vikrentcar_{hook}_paypalcheckout
	// before_begin usa do_action con un array; after_* usan do_action_ref_array.
	add_action('vikrentcar_payment_before_begin_transaction_paypalcheckout', array('MDZ_VRC_PayPal_USD', 'before_begin'), 10, 1);
	add_action('vikrentcar_payment_after_begin_transaction_paypalcheckout', array('MDZ_VRC_PayPal_USD', 'after_begin'), 10, 2);
	add_action('vikrentcar_payment_after_validate_transaction_paypalcheckout', array('MDZ_VRC_PayPal_USD', 'after_validate'), 10, 3);
}


/* ------------------------------------------------------------------
 * BT #31757 (14/11/2026): notas de pago y pagos tardíos para PayPal.
 * La clase MDZ_VRC_PayNotes es la misma que traen mdz-mercadopago 1.0.7
 * y andes-pay-stripe 1.3.1 (se define una sola vez).
 * ------------------------------------------------------------------ */
/**
 * MDZ — Notas de pago para VikRentCar (BT #31757). Mismo código en mdz-mercadopago,
 * andes-pay-stripe y el snippet 90 (PayPal); se define una sola vez (class_exists).
 *
 * - note_confirmed(): nota en el historial de la reserva cuando VikRentCar la confirmó
 *   por un pago online ("Seña 30% pagada por ... — ARS X — id transacción Y — saldo ARS Z al retirar").
 * - late_payment(): un pago aprobado llegó con la reserva ya confirmada o cancelada
 *   (VikRentCar lo ignora). Se deja nota en el historial y se avisa por mail al admin.
 *   NO se suma al pagado (totpaid): el equipo puede haberlo cargado a mano.
 *
 * Idempotente por id de transacción: add_option() es un INSERT con clave única, así que
 * si llegan webhook + retorno + cron a la vez, sólo uno escribe.
 */
if (!class_exists('MDZ_VRC_PayNotes')) {
	class MDZ_VRC_PayNotes
	{
		const VERSION = '1.0.0';

		/** Pagos que nunca se reprocesan (orden del dueño). */
		public static function excluded_txns()
		{
			return array('187835259430');
		}

		public static function is_excluded($txn)
		{
			return in_array((string) $txn, self::excluded_txns(), true);
		}

		public static function money($n)
		{
			$n   = (float) $n;
			$dec = (abs($n - round($n)) >= 0.005) ? 2 : 0;
			return number_format($n, $dec, ',', '.');
		}

		public static function order($order_id)
		{
			global $wpdb;
			return $wpdb->get_row($wpdb->prepare(
				"SELECT id, status, totpaid, order_total, idpayment, sid, ts FROM {$wpdb->prefix}vikrentcar_orders WHERE id = %d",
				(int) $order_id
			), ARRAY_A);
		}

		public static function order_by_sid_ts($sid, $ts)
		{
			global $wpdb;
			return $wpdb->get_row($wpdb->prepare(
				"SELECT id, status, totpaid, order_total, idpayment, sid, ts FROM {$wpdb->prefix}vikrentcar_orders WHERE sid = %s AND ts = %s",
				(string) $sid,
				(string) $ts
			), ARRAY_A);
		}

		/** Toma atómica: true sólo la primera vez para esta clave. */
		protected static function claim($key)
		{
			return add_option('mdz_paynote_' . md5($key), time(), '', 'no');
		}

		protected static function has_txn_note($order_id, $txn)
		{
			global $wpdb;
			$like = '%' . $wpdb->esc_like('id transacción ' . $txn) . '%';
			return (bool) $wpdb->get_var($wpdb->prepare(
				"SELECT id FROM {$wpdb->prefix}vikrentcar_orderhistory WHERE idorder = %d AND descr LIKE %s LIMIT 1",
				(int) $order_id,
				$like
			));
		}

		/** Inserta en el historial de VikRentCar (misma forma que VikRentCarOrderHistory::store, tipo PU). */
		protected static function add_history($order_id, $descr)
		{
			global $wpdb;
			$o = self::order($order_id);
			if (!$o) {
				return false;
			}
			return (bool) $wpdb->insert($wpdb->prefix . 'vikrentcar_orderhistory', array(
				'idorder' => (int) $order_id,
				'dt'      => gmdate('Y-m-d H:i:s'),
				'type'    => 'PU',
				'descr'   => $descr,
				'totpaid' => (float) $o['totpaid'],
				'total'   => (float) $o['order_total'],
			), array('%d', '%s', '%s', '%s', '%f', '%f'));
		}

		public static function admin_email()
		{
			global $wpdb;
			$to = (string) $wpdb->get_var("SELECT setting FROM {$wpdb->prefix}vikrentcar_config WHERE param = 'adminemail' LIMIT 1");
			$to = trim($to);
			if (!is_email($to)) {
				$to = (string) get_option('admin_email');
			}
			return is_email($to) ? $to : '';
		}

		/**
		 * Nota después de que VikRentCar confirmó la reserva con este pago.
		 *
		 * @param int    $order_id
		 * @param string $method   "Mercado Pago", "Stripe", "PayPal"
		 * @param float  $amount   monto registrado en ARS
		 * @param string $txn      id de la transacción
		 * @param string $extra    texto opcional (ej. "cobrado USD 136,50")
		 */
		public static function note_confirmed($order_id, $method, $amount, $txn, $extra = '')
		{
			$txn = trim((string) $txn);
			if (!$order_id || $txn === '' || self::is_excluded($txn)) {
				return false;
			}
			$o = self::order($order_id);
			if (!$o || $o['status'] !== 'confirmed') {
				return false;
			}
			if (self::has_txn_note($order_id, $txn) || !self::claim('ok|' . (int) $order_id . '|' . $txn)) {
				return false;
			}
			$total = (float) $o['order_total'];
			$paid  = (float) $o['totpaid'];
			$amount = (float) $amount;
			if ($total <= 0 || $paid >= $total - 1) {
				$descr = sprintf('Pago total pagado por %s — ARS %s — id transacción %s', $method, self::money($amount), $txn);
			} else {
				$pct   = (int) round($amount / $total * 100);
				$descr = sprintf(
					'Seña %d%% pagada por %s — ARS %s — id transacción %s — saldo ARS %s al retirar',
					$pct,
					$method,
					self::money($amount),
					$txn,
					self::money(max(0, $total - $paid))
				);
			}
			if ($extra !== '') {
				$descr .= ' (' . $extra . ')';
			}
			return self::add_history($order_id, $descr);
		}

		/**
		 * Pago aprobado que llegó con la reserva ya confirmada o cancelada.
		 *
		 * @return bool true si es nuevo y se registró/avisó.
		 */
		public static function late_payment($order_id, $method, $amount, $txn, $extra = '')
		{
			$txn = trim((string) $txn);
			if (!$order_id || $txn === '' || self::is_excluded($txn)) {
				return false;
			}
			$o = self::order($order_id);
			if (!$o || !in_array($o['status'], array('confirmed', 'cancelled'), true)) {
				return false;
			}
			if (self::has_txn_note($order_id, $txn) || !self::claim('late|' . (int) $order_id . '|' . $txn)) {
				return false;
			}
			$estado = $o['status'] === 'cancelled' ? 'cancelada' : 'confirmada';
			$descr  = sprintf(
				'PAGO RECIBIDO CON LA RESERVA YA %s: %s — ARS %s — id transacción %s. VikRentCar no lo sumó al pagado: revisar y cargarlo a mano si corresponde.',
				strtoupper($estado),
				$method,
				self::money($amount),
				$txn
			);
			if ($extra !== '') {
				$descr .= ' (' . $extra . ')';
			}
			self::add_history($order_id, $descr);

			$to = self::admin_email();
			if ($to) {
				$link = admin_url('admin.php?page=vikrentcar&task=editorder&cid[]=' . (int) $order_id);
				$body = sprintf(
					"Llegó un pago aprobado para la reserva #%d, que ya estaba %s.\nVikRentCar ignora estos pagos: no lo sumó al pagado ni cambió el estado.\n\nMedio: %s\nMonto: ARS %s%s\nId de transacción: %s\nTotal de la reserva: ARS %s\nPagado registrado hoy: ARS %s\n\nQué hacer: revisar el pago en %s y, si corresponde, cargarlo a mano en la reserva (o devolverlo si la reserva está cancelada).\n%s\n",
					(int) $order_id,
					$estado,
					$method,
					self::money($amount),
					$extra !== '' ? ' (' . $extra . ')' : '',
					$txn,
					self::money($o['order_total']),
					self::money($o['totpaid']),
					$method,
					$link
				);
				wp_mail($to, sprintf('[MDZ] Pago recibido en reserva #%d ya %s', (int) $order_id, $estado), $body);
			}
			return true;
		}
	}
}

if (!class_exists('MDZ_VRC_PayPal_Notes')) {
	class MDZ_VRC_PayPal_Notes
	{
		/**
		 * C: después de que VikRentCar confirmó la reserva con PayPal (driver paypalcheckout).
		 * do_action_ref_array(hook, array(&$payment, $res))
		 */
		public static function after_validation($payment, $res = false)
		{
			if (!$res || !is_object($payment) || !method_exists($payment, 'get') || !class_exists('MDZ_VRC_PayNotes')) {
				return;
			}
			try {
				$order_id = (int) $payment->get('id', 0);
				$ppid     = isset($_REQUEST['payment_id']) ? sanitize_text_field(wp_unslash($_REQUEST['payment_id'])) : '';
				$fresh    = MDZ_VRC_PayNotes::order($order_id);
				if (!$order_id || $ppid === '' || !$fresh) {
					return;
				}
				$amount = (float) $fresh['totpaid'] - (float) $payment->get('totpaid', 0);
				$txn    = get_option('mdz_vrc_paypal_usd_txn_' . preg_replace('/[^A-Za-z0-9_\-]/', '', (string) $payment->get('sid', '')));
				$extra  = '';
				if (is_array($txn) && !empty($txn['paypal_order_id']) && $txn['paypal_order_id'] === $ppid) {
					if ($amount <= 0 && isset($txn['ars_recorded'])) {
						$amount = (float) $txn['ars_recorded'];
					}
					if (!empty($txn['paypal_usd_paid'])) {
						$extra = 'cobrado USD ' . number_format((float) $txn['paypal_usd_paid'], 2, ',', '.')
							. (!empty($txn['rate']) ? ' a un dólar de ' . MDZ_VRC_PayNotes::money($txn['rate']) : '');
					}
				}
				MDZ_VRC_PayNotes::note_confirmed($order_id, 'PayPal', $amount, $ppid, $extra);
			} catch (\Throwable $e) {
				error_log('MDZ PayPal note: ' . $e->getMessage());
			}
		}

		/**
		 * B: el cliente vuelve de PayPal (task=notifypayment&payment_id=…) pero la reserva ya
		 * está confirmada o cancelada. VikRentCar no carga el driver y el pago se pierde en
		 * silencio. Se revalida con PayPal (COMPLETED, custom_id = reserva) y se avisa.
		 */
		public static function late_check()
		{
			if (is_admin() || !class_exists('MDZ_VRC_PayNotes')) {
				return;
			}
			$task = isset($_REQUEST['task']) ? sanitize_key(wp_unslash($_REQUEST['task'])) : '';
			$ppid = isset($_REQUEST['payment_id']) ? sanitize_text_field(wp_unslash($_REQUEST['payment_id'])) : '';
			$sid  = isset($_REQUEST['sid']) ? sanitize_text_field(wp_unslash($_REQUEST['sid'])) : '';
			$ts   = isset($_REQUEST['ts']) ? sanitize_text_field(wp_unslash($_REQUEST['ts'])) : '';
			if ($task !== 'notifypayment' || $ppid === '' || $sid === '' || $ts === '' || !preg_match('/^[A-Za-z0-9\-]{5,64}$/', $ppid)) {
				return;
			}
			try {
				$order = MDZ_VRC_PayNotes::order_by_sid_ts($sid, $ts);
				if (!$order || !in_array($order['status'], array('confirmed', 'cancelled'), true)) {
					return;
				}
				global $wpdb;
				$pid = (int) strtok((string) $order['idpayment'], '=');
				$gp  = $wpdb->get_row($wpdb->prepare("SELECT file, params FROM {$wpdb->prefix}vikrentcar_gpayments WHERE id = %d", $pid), ARRAY_A);
				if (!$gp || $gp['file'] !== 'paypal_checkout') {
					return;
				}
				$txn = get_option('mdz_vrc_paypal_usd_txn_' . preg_replace('/[^A-Za-z0-9_\-]/', '', $sid));
				if (is_array($txn) && !empty($txn['paypal_order_id']) && $txn['paypal_order_id'] === $ppid) {
					return; // ya aplicado normalmente (recarga de la página de vuelta)
				}
				$pp = self::fetch_order($ppid, (array) json_decode((string) $gp['params'], true));
				if (!$pp || !$pp['completed'] || (string) $pp['custom_id'] !== (string) $order['id']) {
					return;
				}
				$extra = 'cobrado ' . $pp['currency'] . ' ' . number_format($pp['amount'], 2, ',', '.');
				$ars   = $pp['amount'];
				if ($pp['currency'] === 'USD') {
					$rate = (is_array($txn) && !empty($txn['rate'])) ? (float) $txn['rate'] : 0.0;
					if ($rate <= 0 && class_exists('MDZ_VRC_PayPal_USD')) {
						$r = MDZ_VRC_PayPal_USD::get_rate();
						$rate = $r ? (float) $r['rate'] : 0.0;
					}
					$ars = $rate > 0 ? round($pp['amount'] * $rate, 2) : 0.0;
					if ($rate > 0) {
						$extra .= ' a un dólar de ' . MDZ_VRC_PayNotes::money($rate);
					}
				}
				$extra .= ', aviso por retorno del cliente';
				MDZ_VRC_PayNotes::late_payment((int) $order['id'], 'PayPal', $ars, $ppid, $extra);
			} catch (\Throwable $e) {
				error_log('MDZ PayPal late: ' . $e->getMessage());
			}
		}

		/** @return array|false {completed, currency, amount, custom_id} */
		protected static function fetch_order($ppid, array $params)
		{
			$live   = (isset($params['environment']) ? $params['environment'] : 'live') === 'live';
			$cid    = (string) ($live ? (isset($params['client_id']) ? $params['client_id'] : '') : (isset($params['client_id_test']) ? $params['client_id_test'] : ''));
			$secret = (string) ($live ? (isset($params['client_secret']) ? $params['client_secret'] : '') : (isset($params['client_secret_test']) ? $params['client_secret_test'] : ''));
			if ($cid === '' || $secret === '') {
				return false;
			}
			$base = $live ? 'https://api.paypal.com' : 'https://api.sandbox.paypal.com';
			$res  = wp_remote_get($base . '/v2/checkout/orders/' . rawurlencode($ppid), array(
				'timeout' => 10,
				'headers' => array(
					'Content-Type'  => 'application/json',
					'Authorization' => 'Basic ' . base64_encode($cid . ':' . $secret),
				),
			));
			if (is_wp_error($res) || (int) wp_remote_retrieve_response_code($res) !== 200) {
				return false;
			}
			$o = json_decode(wp_remote_retrieve_body($res));
			if (!is_object($o) || empty($o->purchase_units) || !is_array($o->purchase_units)) {
				return false;
			}
			$amount = 0.0;
			$curr   = '';
			$custom = '';
			foreach ($o->purchase_units as $u) {
				if ($custom === '' && isset($u->custom_id)) {
					$custom = (string) $u->custom_id;
				}
				if (!isset($u->amount->currency_code, $u->amount->value)) {
					continue;
				}
				$c = strtoupper((string) $u->amount->currency_code);
				if ($curr === '') {
					$curr = $c;
				}
				if ($c === $curr) {
					$amount += (float) $u->amount->value;
				}
			}
			return array(
				'completed' => isset($o->status) && strtoupper((string) $o->status) === 'COMPLETED' && $amount > 0,
				'currency'  => $curr,
				'amount'    => $amount,
				'custom_id' => $custom,
			);
		}
	}
}

if (!defined('MDZ_VRC_PAYPAL_NOTES_LOADED') && function_exists('add_action')) {
	define('MDZ_VRC_PAYPAL_NOTES_LOADED', true);
	add_action('vikrentcar_payment_on_after_validation_paypalcheckout', array('MDZ_VRC_PayPal_Notes', 'after_validation'), 10, 2);
	add_action('vikrentcar_before_dispatch', array('MDZ_VRC_PayPal_Notes', 'late_check'), 5);
}
