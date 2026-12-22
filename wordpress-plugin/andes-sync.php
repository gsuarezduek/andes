<?php
/**
 * Plugin Name: Andes Sync (VikRentCar → Andes)
 * Description: Expone las reservas de VikRentCar por REST, de solo lectura y con token, para que la app Andes las sincronice sin abrir el MySQL a internet.
 * Version: 1.18.0
 * Author: MDZ Rent a Car
 *
 * v1.18.0: Andes maneja las temporadas de la web (precios en USD de Andes):
 *          PUT /seasons (token de escritura) reemplaza TODAS las temporadas de
 *          VikRentCar por las que manda Andes, en una transacción, y la
 *          primera vez pasa `diffcost` a 4 decimales (el % exacto para que el
 *          precio de 1 día dé justo en pesos). GET /seasons?raw=1 devuelve
 *          todas las columnas de todas (la foto para restaurar), y /seasons
 *          normal ahora también trae los descuentos (type=2) con el % en
 *          negativo.
 * v1.17.0: PUT /rates/{idcar} (token de escritura): Andes arma la tabla de
 *          precios por cantidad de días desde el precio de 1 día y la regla
 *          de alquiler largo. Solo cambia `cost` de las filas que ya existen
 *          (no crea ni borra: las órdenes apuntan a esas filas por `idtar`).
 * v1.16.0: nuevo endpoint /rates (solo lectura): la tabla de precios de cada
 *          modelo por cantidad de días (`dispcost`), para la pantalla de
 *          Tarifas de Andes. Va con el grupo "Tarifa y temporadas".
 * v1.15.0: Andes también cambia y cancela órdenes que entraron por la web
 *          (no las suyas): PUT /orders/{id} mueve fechas, modelo/unidad y
 *          total (lo que diga Andes) y DELETE /orders/{id} la cancela igual
 *          que el panel. Mismo token de escritura; cada cambio queda en el
 *          historial de la orden. No manda emails al cliente.
 * v1.14.0: las reservas manuales de Andes ocupan su auto en la web por el
 *          mismo /blocks, con `kind: "rental"` y `name` (el cliente): la
 *          orden lleva el nombre del cliente en vez de BLOQUEO. Sin esos
 *          campos, todo sigue igual que en 1.13.0.
 * v1.13.0: bloqueos de autos desde Andes (única escritura del plugin, con su
 *          propio token ANDES_SYNC_WRITE_TOKEN). POST /blocks crea una orden
 *          confirmada sin cliente atada a la unidad (no un "cierre" de
 *          VikRentCar, que cerraría todas las unidades del modelo); PUT
 *          /blocks/{id} cambia sus fechas y DELETE /blocks/{id} la cancela,
 *          igual que el panel. Solo tocan órdenes marcadas en `adminnotes`
 *          con "andes-block:<id>". /bookings agrega `andesBlockId`
 *          (estructural) para que el sync no las importe como reservas.
 * v1.12.0: /bookings agrega `receipts` (comprobantes de pago que el cliente
 *          subió desde la página de la orden: id, ts, mime, locked; tabla
 *          vikrentcar_mdz_receipts del VikRentCar de MDZ) y se agrega
 *          /receipts/{id}, que devuelve el archivo. Grupo Económico. Si la
 *          tabla no existe (VikRentCar sin comprobantes), `receipts` va vacío.
 * v1.11.1: la página de ajustes vive dentro del menú VikRentCar; si VikRentCar
 *          no está activo vuelve a Ajustes; la URL vieja redirige.
 * v1.11.0: /cars agrega `characteristics` (nombres de las características del
 *          modelo, ej. "Transmisión: Manual") y `categories` (ej. "SUV",
 *          "Automático"). Andes los usa para la caja y el SUV de cada auto.
 * v1.10.0: nuevo endpoint /places: lugares de retiro/devolución, costos por
 *          lugar ("Location Fees", locfees) y los lugares habilitados de cada
 *          modelo (cars.idplace/idretplace). Andes calcula el traslado en el
 *          presupuestador igual que la web. Grupo "Tarifa y temporadas".
 * v1.9.0: /payments agrega `priceAdjustment` por método: el descuento o
 *         recargo que VikRentCar aplica al total al pagar con ese método
 *         (gpayments.charge + ch_disc + val_pcent). Andes lo usa en sus
 *         cotizadores para mostrar el precio según la forma de pago.
 * v1.8.0: nuevo endpoint /payments: métodos de pago de VikRentCar
 *         (gpayments: id, nombre, publicado) + cada "id=Nombre" visto en las
 *         órdenes. Andes muestra solo los activos y detecta renombres por el id.
 *         Grupo Económico.
 * v1.7.1: fix de `couponCode` — `orders.coupon` real viene como
 *         "%desc;montoDesc;CODIGO" (ej. "10;23000;MDZLOVER"), no solo el
 *         código. Ahora se extrae únicamente el código (último segmento).
 * v1.7.0: /bookings agrega `couponCode` (código de cupón/descuento, orders.coupon).
 *         Grupo Económico, junto a paymentMethod/optionals.
 * v1.6.0: /cars agrega `avail` (toggle de disponibilidad del modelo). Andes lo
 *         usa para **reactivar automáticamente** unidades archivadas cuando el
 *         modelo vuelve a estar disponible al correr "Importar flota". Nunca
 *         archiva solo (eso sigue siendo 100% manual).
 * v1.5.0: /bookings agrega `paymentMethod` (nombre del método de pago, de
 *         orders.idpayment; SIN el paymentlog con datos de tarjeta). Grupo Económico.
 * v1.4.0: /bookings agrega `optionals` (opcionales elegidos, "id:cant;") y se
 *         agrega /optionals (catálogo: packs de km, mejora de seguro). Andes los
 *         mapea a accesorios + franquicia. Grupo Económico.
 * v1.3.0: /bookings agrega `country` (país del cliente, grupo Cliente) y
 *         `totpaid` (pagado/anticipo de la reserva, grupo Económico → precarga
 *         la "Seña" en la entrega de Andes).
 * v1.2.0: pantalla de ajustes (Ajustes → Andes Sync) con toggles agrupados para
 *         elegir qué datos se comparten (cliente/PII, económico, texto libre,
 *         extras de la reserva y tarifa/temporadas). Los campos estructurales
 *         (clave del upsert, mapeo de unidad y fechas) van siempre.
 * v1.1.0: /cars agrega baseDailyRate (dispcost days=1) y se agrega /seasons
 *         (ajustes de tarifa por temporada) para la tarifa por día en la ficha.
 *
 * INSTALACIÓN
 * -----------
 * Podés instalarlo como plugin normal (recomendado si querés usar los toggles) o
 * como mu-plugin. Como plugin normal aparece en Ajustes → Andes Sync.
 *
 * 1a. Plugin normal: subí este archivo (o su .zip) a wp-content/plugins/ y
 *     activalo desde Plugins. Vas a ver el menú Ajustes → Andes Sync.
 * 1b. mu-plugin: subilo a wp-content/mu-plugins/andes-sync.php (si la carpeta no
 *     existe, creala). Los "must-use plugins" se activan solos y no se pueden
 *     desactivar por error desde el panel (la pantalla de ajustes igual aparece).
 * 2. Definí el token en wp-config.php (arriba de "That's all, stop editing"):
 *
 *        define('ANDES_SYNC_TOKEN', 'un-secreto-largo-y-aleatorio');
 *
 *    Usá el mismo valor en Andes como WP_REST_TOKEN.
 * 3. Probá:
 *        curl -H "X-Andes-Token: TU_TOKEN" \
 *             "https://mdzrentacar.com/wp-json/andes/v1/cars"
 *
 * SEGURIDAD
 * ---------
 * - La lectura ejecuta solo SELECT sobre las tablas wp_vikrentcar_*.
 * - Requiere el header X-Andes-Token (o ?token=) igual a ANDES_SYNC_TOKEN.
 * - Escritura (v1.13.0, bloqueos de autos): solo con el header X-Andes-Token
 *   igual a ANDES_SYNC_WRITE_TOKEN (otro valor, nunca por ?token=). Sin esa
 *   constante en wp-config.php, Andes no puede escribir nada. Solo crea,
 *   cambia de fechas o cancela órdenes marcadas como bloqueo de Andes.
 * - No expone datos si el token no está definido.
 * - Con esto podés CERRAR el "Remote MySQL" de Hostinger (dejarlo en localhost).
 */

if (!defined('ABSPATH')) {
    exit;
}

/* ---------------------------------------------------------------------------
 * Ajustes: qué datos se comparten (toggles agrupados)
 * -------------------------------------------------------------------------*/

define('ANDES_SYNC_OPTION', 'andes_sync_options');

/** Grupos apagables (los estructurales no están: van siempre). Todo ON por defecto. */
function andes_sync_default_opts()
{
    return [
        'share_client'        => 1, // clientName, clientEmail, clientPhone, clientDocNumber
        'share_financial'     => 1, // orderTotal, carCost
        'share_custdata'      => 1, // custData (texto libre de la reserva)
        'share_booking_extra' => 1, // createdUnix, days, lang, carName, pickupPlace, returnPlace
        'share_rates'         => 1, // baseDailyRate (/cars) y endpoints /seasons y /places
    ];
}

function andes_sync_opts()
{
    $saved = get_option(ANDES_SYNC_OPTION, []);
    if (!is_array($saved)) {
        $saved = [];
    }
    return array_merge(andes_sync_default_opts(), $saved);
}

/** ¿Está habilitado compartir este grupo? */
function andes_sync_share($key)
{
    $o = andes_sync_opts();
    return !empty($o[$key]);
}

function andes_sync_sanitize_opts($input)
{
    $out = [];
    foreach (array_keys(andes_sync_default_opts()) as $k) {
        $out[$k] = empty($input[$k]) ? 0 : 1;
    }
    return $out;
}

add_action('admin_init', function () {
    register_setting('andes_sync', ANDES_SYNC_OPTION, [
        'type'              => 'array',
        'sanitize_callback' => 'andes_sync_sanitize_opts',
        'default'           => andes_sync_default_opts(),
    ]);
});

function andes_sync_in_vrc()
{
    return in_array('vikrentcar/vikrentcar.php', (array) get_option('active_plugins', []), true);
}

add_action('admin_menu', function () {
    global $admin_page_hooks;
    if (!empty($admin_page_hooks['vikrentcar'])) {
        add_submenu_page('vikrentcar', 'Andes Sync', 'Andes Sync', 'manage_options', 'andes-sync', 'andes_sync_settings_page');
    } else {
        add_options_page('Andes Sync', 'Andes Sync', 'manage_options', 'andes-sync', 'andes_sync_settings_page');
    }
}, 99);

add_action('admin_init', function () {
    global $pagenow;
    if ('options-general.php' === $pagenow && isset($_GET['page']) && 'andes-sync' === $_GET['page'] && andes_sync_in_vrc() && 'GET' === $_SERVER['REQUEST_METHOD']) {
        wp_safe_redirect(admin_url('admin.php?' . http_build_query(wp_unslash($_GET))));
        exit;
    }
});

/** Link "Configuración" en la fila del plugin (Plugins → Andes Sync). */
add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
    $url = admin_url((andes_sync_in_vrc() ? 'admin.php' : 'options-general.php') . '?page=andes-sync');
    $link = '<a href="' . esc_url($url) . '">Configuración</a>';
    array_unshift($links, $link);
    return $links;
});

/** Grupos con su etiqueta y los campos que incluyen (para mostrarlos en el panel). */
function andes_sync_groups()
{
    return [
        'share_client'        => ['Cliente (datos personales)', 'clientName, clientEmail, clientPhone, clientDocNumber, clientCountry'],
        'share_financial'     => ['Económico', 'orderTotal, totpaid (pagado), carCost, optionals (+ catálogo /optionals), paymentMethod (+ métodos de pago /payments), couponCode, receipts (comprobantes de pago + archivo en /receipts/{id})'],
        'share_custdata'      => ['Texto libre de la reserva', 'custData (la "Info de la reserva")'],
        'share_booking_extra' => ['Extras de la reserva', 'createdUnix, days, lang, carName, pickupPlace, returnPlace'],
        'share_rates'         => ['Tarifa y temporadas', 'baseDailyRate en /cars, los endpoints /rates (precios por cantidad de días) y /seasons, y /places (lugares y costos de traslado)'],
    ];
}

function andes_sync_settings_page()
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $opts       = andes_sync_opts();
    $token_set  = defined('ANDES_SYNC_TOKEN') && ANDES_SYNC_TOKEN !== '';
    ?>
    <div class="wrap">
        <?php if ('options-general.php' !== $GLOBALS['pagenow']) { settings_errors(); } ?>
        <h1>Andes Sync</h1>
        <p>Elegí qué datos comparte el plugin con la app Andes. Los campos
           <strong>estructurales</strong> se envían siempre porque el sync no
           funciona sin ellos.</p>

        <p>
            Token:
            <?php if ($token_set): ?>
                <strong style="color:#1a7f37">definido</strong> en <code>wp-config.php</code> ✓
            <?php else: ?>
                <strong style="color:#b32d2e">no definido</strong> — agregá
                <code>define('ANDES_SYNC_TOKEN', '…');</code> en <code>wp-config.php</code>.
            <?php endif; ?>
        </p>

        <h2>Siempre se comparten (estructural)</h2>
        <p><code>wpBookingId, status, idcar, carindex, startUnix, endUnix</code> —
           clave del upsert, mapeo de unidad y fechas.</p>

        <form method="post" action="options.php">
            <?php settings_fields('andes_sync'); ?>
            <h2>Opcionales</h2>
            <table class="form-table" role="presentation">
                <tbody>
                <?php foreach (andes_sync_groups() as $key => $g): ?>
                    <tr>
                        <th scope="row"><?php echo esc_html($g[0]); ?></th>
                        <td>
                            <label>
                                <input type="checkbox"
                                       name="<?php echo esc_attr(ANDES_SYNC_OPTION . '[' . $key . ']'); ?>"
                                       value="1" <?php checked(!empty($opts[$key])); ?> />
                                Compartir
                            </label>
                            <p class="description"><code><?php echo esc_html($g[1]); ?></code></p>
                        </td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
            <p class="description">Un campo apagado se envía como <code>null</code>
               (o, para tarifa/temporadas, el endpoint queda vacío y la ficha del
               auto muestra "—"). Andes tolera todos estos como nulos.</p>
            <?php submit_button('Guardar cambios'); ?>
        </form>
    </div>
    <?php
}

add_action('rest_api_init', function () {
    register_rest_route('andes/v1', '/bookings', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_bookings',
        'permission_callback' => 'andes_sync_authorized',
        'args'                => [
            'from'            => ['sanitize_callback' => 'absint'],
            'to'              => ['sanitize_callback' => 'absint'],
            'include_standby' => ['sanitize_callback' => 'absint'],
        ],
    ]);

    register_rest_route('andes/v1', '/cars', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_cars',
        'permission_callback' => 'andes_sync_authorized',
    ]);

    register_rest_route('andes/v1', '/seasons', [
        [
            'methods'             => 'GET',
            'callback'            => 'andes_sync_seasons',
            'permission_callback' => 'andes_sync_authorized',
            'args'                => ['raw' => ['sanitize_callback' => 'absint']],
        ],
        [
            'methods'             => 'PUT',
            'callback'            => 'andes_sync_seasons_replace',
            'permission_callback' => 'andes_sync_write_authorized',
        ],
    ]);

    register_rest_route('andes/v1', '/fx', [
        [
            'methods'             => 'GET',
            'callback'            => 'andes_sync_fx_get',
            'permission_callback' => 'andes_sync_authorized',
        ],
        [
            'methods'             => 'PUT',
            'callback'            => 'andes_sync_fx_put',
            'permission_callback' => 'andes_sync_write_authorized',
        ],
    ]);

    register_rest_route('andes/v1', '/rates', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_rates',
        'permission_callback' => 'andes_sync_authorized',
    ]);

    register_rest_route('andes/v1', '/rates/(?P<idcar>\\d+)', [
        'methods'             => 'PUT',
        'callback'            => 'andes_sync_rates_update',
        'permission_callback' => 'andes_sync_write_authorized',
        'args'                => ['idcar' => ['sanitize_callback' => 'absint']],
    ]);

    register_rest_route('andes/v1', '/optionals', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_optionals',
        'permission_callback' => 'andes_sync_authorized',
    ]);

    register_rest_route('andes/v1', '/payments', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_payments',
        'permission_callback' => 'andes_sync_authorized',
    ]);

    register_rest_route('andes/v1', '/places', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_places',
        'permission_callback' => 'andes_sync_authorized',
    ]);

    register_rest_route('andes/v1', '/blocks', [
        'methods'             => 'POST',
        'callback'            => 'andes_sync_block_create',
        'permission_callback' => 'andes_sync_write_authorized',
    ]);

    register_rest_route('andes/v1', '/blocks/(?P<id>\\d+)', [
        [
            'methods'             => 'PUT',
            'callback'            => 'andes_sync_block_update',
            'permission_callback' => 'andes_sync_write_authorized',
            'args'                => ['id' => ['sanitize_callback' => 'absint']],
        ],
        [
            'methods'             => 'DELETE',
            'callback'            => 'andes_sync_block_delete',
            'permission_callback' => 'andes_sync_write_authorized',
            'args'                => ['id' => ['sanitize_callback' => 'absint']],
        ],
    ]);

    register_rest_route('andes/v1', '/orders/(?P<id>\\d+)', [
        [
            'methods'             => 'PUT',
            'callback'            => 'andes_sync_order_update',
            'permission_callback' => 'andes_sync_write_authorized',
            'args'                => ['id' => ['sanitize_callback' => 'absint']],
        ],
        [
            'methods'             => 'DELETE',
            'callback'            => 'andes_sync_order_cancel',
            'permission_callback' => 'andes_sync_write_authorized',
            'args'                => ['id' => ['sanitize_callback' => 'absint']],
        ],
    ]);

    register_rest_route('andes/v1', '/receipts/(?P<id>\\d+)', [
        'methods'             => 'GET',
        'callback'            => 'andes_sync_receipt_file',
        'permission_callback' => 'andes_sync_authorized',
        'args'                => [
            'id' => ['sanitize_callback' => 'absint'],
        ],
    ]);
});

/** Autenticación por token compartido (header X-Andes-Token o ?token=). */
function andes_sync_authorized(WP_REST_Request $request)
{
    if (!defined('ANDES_SYNC_TOKEN') || ANDES_SYNC_TOKEN === '') {
        return new WP_Error('andes_no_token', 'ANDES_SYNC_TOKEN no está definido en wp-config.php', ['status' => 503]);
    }
    $provided = $request->get_header('x-andes-token');
    if (!$provided) {
        $provided = $request->get_param('token');
    }
    if (!is_string($provided) || !hash_equals(ANDES_SYNC_TOKEN, $provided)) {
        return new WP_Error('andes_forbidden', 'Token inválido', ['status' => 401]);
    }
    return true;
}

/**
 * Reservas cuyo retiro (ritiro) o devolución (consegna) cae dentro de la ventana.
 * Espeja el SQL del adaptador MySQL de Andes (src/lib/sync/mysql-source.ts).
 */
function andes_sync_bookings(WP_REST_Request $request)
{
    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    $from = (int) $request->get_param('from');
    $to   = (int) $request->get_param('to');
    if ($from <= 0 || $to <= 0 || $to < $from) {
        return new WP_Error('andes_bad_window', 'Parámetros from/to inválidos', ['status' => 400]);
    }
    $include_standby = (int) $request->get_param('include_standby') === 1;

    $statuses = $include_standby
        ? "'confirmed','cancelled','standby'"
        : "'confirmed','cancelled'";

    // Nombres de tabla no pueden ir como placeholders → se interpolan desde el
    // prefijo de WordPress (confiable). Los valores sí van parametrizados.
    $sql = $wpdb->prepare(
        "SELECT o.id, o.status, o.idcar, o.carindex, o.ritiro, o.consegna, o.ts,
                o.days, o.lang, o.nominative, o.custmail, o.phone,
                o.custdata, o.country, o.order_total, o.totpaid, o.car_cost, o.optionals, o.idpayment, o.coupon,
                o.adminnotes,
                car.name AS car_name, pp.name AS pickup_place, rp.name AS return_place,
                c.first_name AS c_first, c.last_name AS c_last,
                c.email AS c_email, c.phone AS c_phone, c.docnum AS c_docnum
         FROM {$p}orders o
         LEFT JOIN {$p}customers_orders co ON co.idorder = o.id
         LEFT JOIN {$p}customers c ON c.id = co.idcustomer
         LEFT JOIN {$p}cars car ON car.id = o.idcar
         LEFT JOIN {$p}places pp ON pp.id = o.idplace
         LEFT JOIN {$p}places rp ON rp.id = o.idreturnplace
         WHERE o.status IN ({$statuses})
           AND ((o.ritiro BETWEEN %d AND %d) OR (o.consegna BETWEEN %d AND %d))
         GROUP BY o.id
         ORDER BY o.id DESC",
        $from, $to, $from, $to
    );

    $rows = $wpdb->get_results($sql, ARRAY_A);
    if ($rows === null) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    $opts     = andes_sync_opts();
    $receipts = !empty($opts['share_financial'])
        ? andes_sync_receipts_by_order(array_map(fn($r) => (int) $r['id'], $rows))
        : null;
    $bookings = array_map(function ($r) use ($opts, $receipts) {
        $b = andes_sync_normalize_order($r, $opts);
        $b['receipts'] = $receipts === null ? null : ($receipts[(int) $r['id']] ?? []);
        return $b;
    }, $rows);
    return new WP_REST_Response(['bookings' => $bookings], 200);
}

/** ¿Existe la tabla de comprobantes del VikRentCar de MDZ? */
function andes_sync_receipts_table()
{
    global $wpdb;
    $table = $wpdb->prefix . 'vikrentcar_mdz_receipts';
    $found = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table)));
    return $found === $table ? $table : null;
}

/** Comprobantes de pago por orden: [idorder => [{id, ts, mime, locked}]]. Sin el nombre del archivo. */
function andes_sync_receipts_by_order(array $ids)
{
    global $wpdb;
    $ids = array_values(array_filter(array_unique($ids)));
    $table = andes_sync_receipts_table();
    if (!$table || empty($ids)) {
        return [];
    }
    $in = implode(',', array_fill(0, count($ids), '%d'));
    $rows = $wpdb->get_results(
        $wpdb->prepare("SELECT id, idorder, ts, mime, locked FROM {$table} WHERE idorder IN ({$in}) ORDER BY id", ...$ids),
        ARRAY_A
    );
    $out = [];
    foreach ((array) $rows as $r) {
        $out[(int) $r['idorder']][] = [
            'id'     => (int) $r['id'],
            'ts'     => (int) $r['ts'],
            'mime'   => (string) $r['mime'],
            'locked' => (int) $r['locked'] === 1,
        ];
    }
    return $out;
}

/** Archivo de un comprobante (solo lectura). Lo sirve el módulo MDZ-RECEIPTS de VikRentCar. */
function andes_sync_receipt_file(WP_REST_Request $request)
{
    if (!andes_sync_share('share_financial')) {
        return new WP_Error('andes_disabled', 'Grupo Económico desactivado en Andes Sync', ['status' => 403]);
    }
    $table = andes_sync_receipts_table();
    if (!$table || !class_exists('MdzReceipts')) {
        return new WP_Error('andes_no_receipts', 'VikRentCar no tiene comprobantes', ['status' => 404]);
    }
    global $wpdb;
    $row = $wpdb->get_row($wpdb->prepare("SELECT * FROM {$table} WHERE id = %d", (int) $request['id']), ARRAY_A);
    if (!$row) {
        return new WP_Error('andes_not_found', 'No existe ese comprobante', ['status' => 404]);
    }
    MdzReceipts::stream($row); // manda el archivo y termina
}

/** Modelos de la flota (seed de vehículos) + tarifa base 1 día (dispcost days=1). */
function andes_sync_cars(WP_REST_Request $request)
{
    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    $rows = $wpdb->get_results(
        "SELECT c.id, c.name, c.units, c.avail, c.idcat, c.idcarat,
                (SELECT MIN(d.cost) FROM {$p}dispcost d WHERE d.idcar = c.id AND d.days = 1) AS base1
         FROM {$p}cars c ORDER BY c.id",
        ARRAY_A
    );
    if ($rows === null) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    // v1.11.0: nombres de características y categorías ("4;7;" → nombres).
    // Si alguna tabla no existiera, se manda null y Andes no toca lo guardado.
    $carats = $wpdb->get_results("SELECT id, name FROM {$p}caratteristiche", ARRAY_A);
    $cats   = $wpdb->get_results("SELECT id, name FROM {$p}categories", ARRAY_A);
    $toMap = function ($list) {
        if (!is_array($list)) {
            return null;
        }
        $m = [];
        foreach ($list as $r) {
            $m[(int) $r['id']] = andes_sync_clean($r['name']);
        }
        return $m;
    };
    $caratMap = $toMap($carats);
    $catMap   = $toMap($cats);
    $resolve = function ($ids, $map) {
        if ($map === null) {
            return null;
        }
        $names = [];
        foreach (explode(';', (string) $ids) as $id) {
            $id = (int) $id;
            if ($id > 0 && !empty($map[$id])) {
                $names[] = $map[$id];
            }
        }
        return $names;
    };

    $shareRates = andes_sync_share('share_rates');
    $cars = array_map(function ($r) use ($shareRates, $resolve, $caratMap, $catMap) {
        return [
            'id'              => (int) $r['id'],
            'name'            => andes_sync_clean($r['name']) ?: ('Modelo ' . (int) $r['id']),
            'units'           => max(1, (int) $r['units']),
            'baseDailyRate'   => $shareRates ? andes_sync_float_or_null($r['base1']) : null,
            'avail'           => (int) $r['avail'] === 1,
            'characteristics' => $resolve($r['idcarat'], $caratMap),
            'categories'      => $resolve($r['idcat'], $catMap),
        ];
    }, $rows);

    return new WP_REST_Response(['cars' => $cars], 200);
}

/**
 * Precios de cada modelo por cantidad de días (v1.16.0): `dispcost` guarda el
 * costo TOTAL de alquilar N días. Con más de un plan de precios se toma el
 * más barato, igual que baseDailyRate en /cars. `rates: null` si el grupo
 * "Tarifa y temporadas" está apagado (Andes no toca lo guardado).
 */
function andes_sync_rates(WP_REST_Request $request)
{
    if (!andes_sync_share('share_rates')) {
        return new WP_REST_Response(['rates' => null], 200);
    }

    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    $rows = $wpdb->get_results(
        "SELECT idcar, days, MIN(cost) AS cost FROM {$p}dispcost
         WHERE days > 0 GROUP BY idcar, days ORDER BY idcar, days",
        ARRAY_A
    );
    if ($rows === null) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    $rates = [];
    foreach ($rows as $r) {
        $cost = andes_sync_float_or_null($r['cost']);
        if ($cost === null) {
            continue;
        }
        $rates[] = ['idcar' => (int) $r['idcar'], 'days' => (int) $r['days'], 'cost' => $cost];
    }

    return new WP_REST_Response(['rates' => $rates], 200);
}

/**
 * Temporadas de ajuste de tarifa en porcentaje (val_pcent=2): recargos (type=1)
 * con el % en positivo y, desde 1.18.0, descuentos (type=2) en negativo.
 * `from`/`to` son segundos dentro del año; `idcars` es "-8-,-5-,". Espeja el
 * adaptador MySQL de Andes (src/lib/sync/mysql-source.ts).
 *
 * Con ?raw=1 (1.18.0): todas las filas con todas sus columnas, tal cual, para
 * la foto que Andes guarda antes de reemplazarlas (y que vuelve al restaurar).
 */
function andes_sync_seasons(WP_REST_Request $request)
{
    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    // La foto completa (1.18.0) que guarda Andes antes de reemplazar las
    // temporadas: siempre, aunque la tarifa no se comparta (si no, la foto
    // quedaría vacía y «Restaurar» borraría todo). `raw: true` le confirma a
    // Andes que el plugin entendió el pedido.
    if ((int) $request->get_param('raw') === 1) {
        $raw = $wpdb->get_results("SELECT * FROM {$p}seasons ORDER BY id", ARRAY_A);
        if ($raw === null) {
            return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
        }
        return new WP_REST_Response(['seasons' => $raw, 'raw' => true], 200);
    }

    // Si la tarifa está apagada, no tiene sentido devolver temporadas.
    if (!andes_sync_share('share_rates')) {
        return new WP_REST_Response(['seasons' => []], 200);
    }

    $rows = $wpdb->get_results(
        "SELECT `from`, `to`, year, diffcost, idcars, type
         FROM {$p}seasons WHERE type IN (1, 2) AND val_pcent = 2",
        ARRAY_A
    );
    if ($rows === null) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    $seasons = [];
    foreach ($rows as $r) {
        if ($r['from'] === null || $r['to'] === null) {
            continue;
        }
        $idcars = [];
        if (preg_match_all('/-(\d+)-/', (string) $r['idcars'], $m)) {
            $idcars = array_map('intval', $m[1]);
        }
        $seasons[] = [
            'from'        => (int) $r['from'],
            'to'          => (int) $r['to'],
            'year'        => andes_sync_int_or_null($r['year']),
            'diffPercent' => (int) $r['type'] === 2 ? -(float) $r['diffcost'] : (float) $r['diffcost'],
            'idcars'      => $idcars,
        ];
    }

    return new WP_REST_Response(['seasons' => $seasons], 200);
}

/**
 * Catálogo de opcionales (`wp_vikrentcar_optionals`): packs de km, mejora de
 * seguro, etc. Andes los mapea a accesorios (importe) y franquicia (mejora de
 * seguro). Gateado por el grupo Económico (igual que `optionals` en /bookings).
 */
function andes_sync_optionals(WP_REST_Request $request)
{
    if (!andes_sync_share('share_financial')) {
        return new WP_REST_Response(['optionals' => []], 200);
    }

    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    $rows = $wpdb->get_results(
        "SELECT id, name, cost, perday, hmany FROM {$p}optionals ORDER BY ordering, id",
        ARRAY_A
    );
    if ($rows === null) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    $optionals = array_map(function ($r) {
        return [
            'id'      => (int) $r['id'],
            'name'    => andes_sync_clean($r['name']) ?: ('Opcional ' . (int) $r['id']),
            'cost'    => andes_sync_float_or_null($r['cost']),
            'perDay'  => (int) $r['perday'] === 1,
            'hasMany' => (int) $r['hmany'] === 1,
        ];
    }, $rows);

    return new WP_REST_Response(['optionals' => $optionals], 200);
}

/**
 * Métodos de pago de VikRentCar (gpayments) y cada "id=Nombre" que aparece en
 * las órdenes. Con el grupo Económico apagado devuelve `gateways: null` (sin
 * dato), para que Andes no los marque a todos como inactivos.
 */
function andes_sync_payments(WP_REST_Request $request)
{
    if (!andes_sync_share('share_financial')) {
        return new WP_REST_Response(['gateways' => null, 'seenNames' => []], 200);
    }

    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    // Se prueba de la consulta más completa a la mínima: si la tabla no tuviera
    // las columnas de descuento/recargo, no se informa `priceAdjustment` (Andes
    // no toca lo que tenía); sin `published`, todo lo que existe cuenta como activo.
    $prev = $wpdb->suppress_errors(true);
    $has_published = true;
    $has_charge = true;
    $rows = $wpdb->get_results(
        "SELECT id, name, published, charge, val_pcent, ch_disc FROM {$p}gpayments ORDER BY id",
        ARRAY_A
    );
    if ($wpdb->last_error) {
        $has_charge = false;
        $rows = $wpdb->get_results("SELECT id, name, published FROM {$p}gpayments ORDER BY id", ARRAY_A);
    }
    if ($wpdb->last_error) {
        $has_published = false;
        $rows = $wpdb->get_results("SELECT id, name FROM {$p}gpayments ORDER BY id", ARRAY_A);
    }
    $failed = $wpdb->last_error || $rows === null;
    $seen = $failed ? [] : $wpdb->get_col(
        "SELECT DISTINCT idpayment FROM {$p}orders WHERE idpayment IS NOT NULL AND idpayment <> ''"
    );
    $failed = $failed || $wpdb->last_error;
    $wpdb->suppress_errors($prev);
    if ($failed) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    $gateways = [];
    foreach ($rows as $r) {
        $name = andes_sync_clean($r['name']);
        if ($name === null) {
            continue;
        }
        $gateway = [
            'id'        => (int) $r['id'],
            'name'      => $name,
            'published' => $has_published ? ((int) $r['published'] === 1) : true,
        ];
        if ($has_charge) {
            $gateway['priceAdjustment'] = andes_sync_price_adjustment($r);
        }
        $gateways[] = $gateway;
    }

    $seen_names = [];
    foreach ($seen as $v) {
        $t  = andes_sync_clean($v);
        $eq = $t === null ? false : strpos($t, '=');
        if ($eq === false || $eq === 0) {
            continue;
        }
        $id   = (int) trim(substr($t, 0, $eq));
        $name = trim(substr($t, $eq + 1));
        if ($id > 0 && $name !== '') {
            $seen_names[] = ['id' => $id, 'name' => $name];
        }
    }

    return new WP_REST_Response(['gateways' => $gateways, 'seenNames' => $seen_names], 200);
}

/**
 * Descuento o recargo de un método de pago, como lo aplica VikRentCar al total
 * (site/controller.php, notifypayment): `charge` = valor, `ch_disc` 1 = recargo
 * / 2 = descuento, `val_pcent` 1 = monto fijo / 2 = porcentaje. Devuelve el
 * valor con signo (negativo = descuento) o null si no hay ajuste.
 */
function andes_sync_price_adjustment($r)
{
    $charge = (float) ($r['charge'] ?? 0);
    if ($charge <= 0) {
        return null;
    }
    return [
        'value' => (int) $r['ch_disc'] === 1 ? $charge : -$charge,
        'unit'  => (int) $r['val_pcent'] === 1 ? 'fixed' : 'percent',
    ];
}

/**
 * Lugares de retiro/devolución, costos por lugar y lugares de cada modelo, para
 * que Andes calcule el traslado de un presupuesto igual que la web
 * (VikRentCar::getLocFee + site/controller.php):
 *  - `places`: id, nombre y orden.
 *  - `fees`: un costo por par retiro → devolución (`invert` = vale también al
 *    revés; `anyOneway` = vale para cualquier par de lugares distintos), fijo o
 *    por día (`daily`), con montos distintos según la cantidad de días
 *    (`losOverride`, de "3:20000_5:15000_"). `taxPercent` es el IVA que la web
 *    suma encima (0 si los precios ya lo incluyen, config `ivainclusa`).
 *  - `carPlaces`: lugares habilitados de cada modelo (cars.idplace/idretplace,
 *    "1;3;"). Lista vacía = todos los lugares (así lo trata VikRentCar).
 * Con el grupo "Tarifa y temporadas" apagado devuelve `places: null` (sin dato).
 */
function andes_sync_places(WP_REST_Request $request)
{
    if (!andes_sync_share('share_rates')) {
        return new WP_REST_Response(['places' => null, 'fees' => [], 'carPlaces' => []], 200);
    }

    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';

    $places = $wpdb->get_results("SELECT id, name, ordering FROM {$p}places ORDER BY ordering, id", ARRAY_A);
    $fees   = $wpdb->get_results(
        "SELECT id, `from`, `to`, daily, cost, idiva, invert, losoverride, any_oneway FROM {$p}locfees ORDER BY id",
        ARRAY_A
    );
    $cars   = $wpdb->get_results("SELECT id, idplace, idretplace FROM {$p}cars ORDER BY id", ARRAY_A);
    if ($places === null || $fees === null || $cars === null) {
        return new WP_Error('andes_db', 'Error de base de datos', ['status' => 500]);
    }

    // IVA: si los precios no lo incluyen (ivainclusa = 0), la web le suma la
    // alícuota del costo (`idiva`) al mostrarlo y al cobrarlo.
    $tax_included = (int) $wpdb->get_var(
        "SELECT setting FROM {$p}config WHERE param = 'ivainclusa'"
    ) === 1;
    $rates = [];
    if (!$tax_included) {
        foreach ((array) $wpdb->get_results("SELECT id, aliq FROM {$p}iva", ARRAY_A) as $r) {
            $rates[(int) $r['id']] = (float) $r['aliq'];
        }
    }

    $out_places = array_map(function ($r) {
        return [
            'id'       => (int) $r['id'],
            'name'     => andes_sync_clean($r['name']) ?: ('Lugar ' . (int) $r['id']),
            'ordering' => (int) $r['ordering'],
        ];
    }, $places);

    $out_fees = array_map(function ($r) use ($tax_included, $rates) {
        $overrides = [];
        foreach (explode('_', (string) $r['losoverride']) as $part) {
            $kv = explode(':', $part);
            if (count($kv) === 2 && (int) $kv[0] > 0 && trim($kv[1]) !== '') {
                $overrides[] = ['days' => (int) $kv[0], 'cost' => (float) $kv[1]];
            }
        }
        $idiva = (int) $r['idiva'];
        return [
            'id'          => (int) $r['id'],
            'from'        => (int) $r['from'],
            'to'          => (int) $r['to'],
            'daily'       => (int) $r['daily'] === 1,
            'cost'        => (float) $r['cost'],
            'taxPercent'  => $tax_included ? 0 : ($rates[$idiva] ?? 0),
            'invert'      => (int) $r['invert'] === 1,
            'anyOneway'   => (int) $r['any_oneway'] === 1,
            'losOverride' => $overrides,
        ];
    }, $fees);

    $out_cars = array_map(function ($r) {
        return [
            'idcar'  => (int) $r['id'],
            'pickup' => andes_sync_id_list($r['idplace']),
            'return' => andes_sync_id_list($r['idretplace']),
        ];
    }, $cars);

    return new WP_REST_Response(['places' => $out_places, 'fees' => $out_fees, 'carPlaces' => $out_cars], 200);
}

/** "1;3;5;" → [1, 3, 5]. Vacío o null → []. */
function andes_sync_id_list($v)
{
    $ids = [];
    foreach (explode(';', (string) $v) as $part) {
        $id = (int) trim($part);
        if ($id > 0) {
            $ids[] = $id;
        }
    }
    return $ids;
}

/**
 * Normaliza una fila de orden a la forma RawBooking que espera Andes.
 * $opts controla qué grupos opcionales se comparten (los apagados van null).
 */
function andes_sync_normalize_order($r, $opts = null)
{
    if ($opts === null) {
        $opts = andes_sync_default_opts();
    }
    $client  = !empty($opts['share_client']);
    $money   = !empty($opts['share_financial']);
    $note    = !empty($opts['share_custdata']);
    $extra   = !empty($opts['share_booking_extra']);

    $name = null;
    if ($client) {
        $full = trim(trim((string) $r['c_first']) . ' ' . trim((string) $r['c_last']));
        $name = andes_sync_clean($full);
        if ($name === null) {
            $name = andes_sync_clean($r['nominative']);
        }
        if ($name === null) {
            $name = 'Sin nombre';
        }
    }

    return [
        // Estructural (siempre)
        'wpBookingId'     => (int) $r['id'],
        'status'          => strtolower((string) $r['status']),
        'idcar'           => andes_sync_int_or_null($r['idcar']),
        'carindex'        => andes_sync_int_or_null($r['carindex']),
        'startUnix'       => (int) $r['ritiro'],
        'endUnix'         => (int) $r['consegna'],
        // Bloqueo cargado desde Andes (v1.13.0): el sync no lo importa como reserva.
        'andesBlockId'    => andes_sync_block_ref_from_notes(isset($r['adminnotes']) ? $r['adminnotes'] : null),
        // Extras de la reserva
        'createdUnix'     => $extra ? andes_sync_int_or_null($r['ts']) : null,
        'days'            => $extra ? andes_sync_int_or_null($r['days']) : null,
        'lang'            => $extra ? andes_sync_clean($r['lang']) : null,
        'carName'         => $extra ? andes_sync_clean($r['car_name']) : null,
        'pickupPlace'     => $extra ? andes_sync_clean($r['pickup_place']) : null,
        'returnPlace'     => $extra ? andes_sync_clean($r['return_place']) : null,
        // Cliente (datos personales)
        'clientName'      => $name,
        'clientEmail'     => $client ? (andes_sync_clean($r['c_email']) ?: andes_sync_clean($r['custmail'])) : null,
        'clientPhone'     => $client ? (andes_sync_clean($r['c_phone']) ?: andes_sync_clean($r['phone'])) : null,
        'clientDocNumber' => $client ? andes_sync_clean($r['c_docnum']) : null,
        'clientCountry'   => $client ? andes_sync_clean($r['country']) : null,
        // Texto libre
        'custData'        => $note ? andes_sync_clean($r['custdata']) : null,
        // Económico
        'orderTotal'      => $money ? andes_sync_float_or_null($r['order_total']) : null,
        'paid'            => $money ? andes_sync_float_or_null($r['totpaid']) : null,
        'carCost'         => $money ? andes_sync_float_or_null($r['car_cost']) : null,
        'optionals'       => $money ? andes_sync_clean($r['optionals']) : null,
        'paymentMethod'   => $money ? andes_sync_payment_method($r['idpayment']) : null,
        'couponCode'      => $money ? andes_sync_coupon_code($r['coupon']) : null,
    ];
}

/** idpayment ("1=Transferencia de Banco") → "Transferencia de Banco". Sin el nombre → null. */
function andes_sync_payment_method($v)
{
    $t = andes_sync_clean($v);
    if ($t === null) {
        return null;
    }
    $eq = strpos($t, '=');
    $name = $eq !== false ? trim(substr($t, $eq + 1)) : $t;
    return $name === '' ? null : $name;
}

/**
 * coupon ("10;23000;MDZLOVER" = % de descuento; monto del descuento; código) →
 * "MDZLOVER". Andes solo muestra el código, no aplica el descuento. Si no hay
 * `;` se asume que el valor ya es el código tal cual.
 */
function andes_sync_coupon_code($v)
{
    $t = andes_sync_clean($v);
    if ($t === null) {
        return null;
    }
    $parts = array_values(array_filter(array_map('trim', explode(';', $t)), fn($p) => $p !== ''));
    if (empty($parts)) {
        return null;
    }
    return end($parts);
}

function andes_sync_clean($v)
{
    if ($v === null) {
        return null;
    }
    $t = trim((string) $v);
    return $t === '' ? null : $t;
}

function andes_sync_int_or_null($v)
{
    return ($v === null || $v === '') ? null : (int) $v;
}

function andes_sync_float_or_null($v)
{
    return ($v === null || $v === '') ? null : (float) $v;
}

/* ---------------------------------------------------------------------------
 * Bloqueos de autos desde Andes (v1.13.0) — la única escritura del plugin.
 *
 * Un bloqueo es una orden confirmada sin cliente, atada a la unidad
 * (`carindex`), con su fila en `busy` (stop_sales = 0): ocupa UNA unidad, como
 * cuando el equipo carga una reserva a mano para bloquear. El "cierre" nativo
 * de VikRentCar (stop_sales = 1) cierra todas las unidades del modelo, por eso
 * no se usa. La orden lleva en `adminnotes` la marca "andes-block:<id de
 * Andes>": solo esas órdenes se pueden cambiar o cancelar por acá, y el sync
 * de Andes las reconoce por `andesBlockId` en /bookings.
 * -------------------------------------------------------------------------*/

define('ANDES_SYNC_BLOCK_MARK', 'andes-block:');

/** Escritura: solo con el header X-Andes-Token = ANDES_SYNC_WRITE_TOKEN (nunca por URL). */
function andes_sync_write_authorized(WP_REST_Request $request)
{
    if (!defined('ANDES_SYNC_WRITE_TOKEN') || ANDES_SYNC_WRITE_TOKEN === '') {
        return new WP_Error('andes_no_write_token', 'ANDES_SYNC_WRITE_TOKEN no está definido en wp-config.php', ['status' => 503]);
    }
    $provided = $request->get_header('x-andes-token');
    if (!is_string($provided) || !hash_equals(ANDES_SYNC_WRITE_TOKEN, $provided)) {
        return new WP_Error('andes_forbidden', 'Token de escritura inválido', ['status' => 401]);
    }
    return true;
}

/** "…andes-block:abc123…" → "abc123". Sin marca → null. */
function andes_sync_block_ref_from_notes($notes)
{
    if (!is_string($notes) || $notes === '') {
        return null;
    }
    return preg_match('/' . preg_quote(ANDES_SYNC_BLOCK_MARK, '/') . '([A-Za-z0-9_-]{6,64})/', $notes, $m) ? $m[1] : null;
}

/** Datos del cuerpo JSON. `$full` = alta (pide modelo y unidad). */
function andes_sync_block_input(WP_REST_Request $request, $full)
{
    $b   = $request->get_json_params();
    $b   = is_array($b) ? $b : [];
    $ref = isset($b['ref']) ? (string) $b['ref'] : '';
    if (!preg_match('/^[A-Za-z0-9_-]{6,64}$/', $ref)) {
        return new WP_Error('andes_bad_input', 'ref inválido', ['status' => 400]);
    }
    $first  = isset($b['startUnix']) ? (int) $b['startUnix'] : 0;
    $second = isset($b['endUnix']) ? (int) $b['endUnix'] : 0;
    if ($first <= 0 || $second <= $first) {
        return new WP_Error('andes_bad_input', 'Fechas inválidas', ['status' => 400]);
    }
    $note = isset($b['note']) ? trim(wp_strip_all_tags((string) $b['note'])) : '';
    $out  = [
        'ref'    => $ref,
        'first'  => $first,
        'second' => $second,
        'note'   => function_exists('mb_substr') ? mb_substr($note, 0, 500) : substr($note, 0, 500),
        'author' => isset($b['author']) ? sanitize_text_field((string) $b['author']) : '',
        // Reserva manual de Andes (v1.14.0): la orden lleva el nombre del cliente.
        'rental' => isset($b['kind']) && $b['kind'] === 'rental',
        // Corto: va en `orders.nominative`.
        'name'   => isset($b['name'])
            ? (function_exists('mb_substr') ? mb_substr(sanitize_text_field((string) $b['name']), 0, 60) : substr(sanitize_text_field((string) $b['name']), 0, 60))
            : '',
    ];
    if ($full) {
        $idcar = isset($b['idcar']) ? (int) $b['idcar'] : 0;
        if ($idcar <= 0) {
            return new WP_Error('andes_bad_input', 'idcar inválido', ['status' => 400]);
        }
        $out['idcar']    = $idcar;
        $out['carindex'] = isset($b['carindex']) && $b['carindex'] !== null && (int) $b['carindex'] > 0 ? (int) $b['carindex'] : null;
    }
    return $out;
}

/** Orden de bloqueo de Andes vigente (confirmada) con esa marca, o null. */
function andes_sync_block_find_by_ref($ref)
{
    global $wpdb;
    $p   = $wpdb->prefix . 'vikrentcar_';
    $row = $wpdb->get_row($wpdb->prepare(
        "SELECT id, idbusy, idcar, carindex, status, adminnotes FROM {$p}orders
          WHERE status = 'confirmed' AND adminnotes LIKE %s ORDER BY id DESC LIMIT 1",
        '%' . $wpdb->esc_like(ANDES_SYNC_BLOCK_MARK . $ref) . '%'
    ), ARRAY_A);
    return $row && andes_sync_block_ref_from_notes($row['adminnotes']) === $ref ? $row : null;
}

/** La orden `$id`, solo si es un bloqueo de Andes con esa marca. */
function andes_sync_block_order($id, $ref)
{
    global $wpdb;
    $p   = $wpdb->prefix . 'vikrentcar_';
    $row = $wpdb->get_row($wpdb->prepare(
        "SELECT id, idbusy, idcar, carindex, status, adminnotes FROM {$p}orders WHERE id = %d",
        (int) $id
    ), ARRAY_A);
    if (!$row || andes_sync_block_ref_from_notes($row['adminnotes']) !== $ref) {
        return null;
    }
    return $row;
}

/** Margen de VikRentCar entre una devolución y el próximo retiro (horas), para `realback`. */
function andes_sync_turnover_seconds()
{
    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';
    $h = $wpdb->get_var("SELECT setting FROM {$p}config WHERE param = 'hoursmorecaravail' LIMIT 1");
    return max(0, (int) $h) * 3600;
}

/**
 * ¿Por qué no se puede ocupar la unidad entre $first y $second? null = libre.
 * Se compara contra la devolución real (`consegna`, sin el margen), igual que
 * el equipo en el wp-admin (MDZ-TURNOVER) y que Andes. Choca con:
 * - un cierre de VikRentCar (stop_sales) del modelo;
 * - otra ocupación de la misma unidad;
 * - el modelo completo: en algún momento del rango, las ocupaciones (con o
 *   sin unidad) más los pagos en curso (`tmplock`) ya llenan todas las unidades.
 */
function andes_sync_block_conflict($idcar, $carindex, $first, $second, $exclude_busy = 0)
{
    global $wpdb;
    $p     = $wpdb->prefix . 'vikrentcar_';
    $units = (int) $wpdb->get_var($wpdb->prepare("SELECT units FROM {$p}cars WHERE id = %d", (int) $idcar));
    if ($units < 1) {
        return 'Ese modelo no existe en VikRentCar.';
    }
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT b.id, b.ritiro, b.consegna, b.stop_sales, o.id AS idorder, o.carindex
           FROM {$p}busy b
           LEFT JOIN {$p}orders o ON o.idbusy = b.id
          WHERE b.idcar = %d AND b.id <> %d AND b.ritiro < %d AND b.consegna > %d",
        (int) $idcar, (int) $exclude_busy, (int) $second, (int) $first
    ), ARRAY_A);
    $intervals = [];
    foreach ((array) $rows as $r) {
        $order = $r['idorder'] ? ' (orden #' . (int) $r['idorder'] . ')' : '';
        if ((int) $r['stop_sales'] === 1) {
            return 'La web tiene el modelo cerrado en esas fechas' . $order . '.';
        }
        if ($carindex !== null && $r['carindex'] !== null && (int) $r['carindex'] === (int) $carindex) {
            return 'Esa unidad ya está ocupada en la web en esas fechas' . $order . '.';
        }
        $intervals[] = [(int) $r['ritiro'], (int) $r['consegna']];
    }
    $locks = $wpdb->get_results($wpdb->prepare(
        "SELECT ritiro, consegna FROM {$p}tmplock WHERE idcar = %d AND `until` > %d AND ritiro < %d AND consegna > %d",
        (int) $idcar, time(), (int) $second, (int) $first
    ), ARRAY_A);
    foreach ((array) $locks as $l) {
        $intervals[] = [(int) $l['ritiro'], (int) $l['consegna']];
    }
    // Máximo de ocupaciones simultáneas dentro del rango (se mide en cada inicio).
    $points = [(int) $first];
    foreach ($intervals as $iv) {
        if ($iv[0] > $first && $iv[0] < $second) {
            $points[] = $iv[0];
        }
    }
    foreach ($points as $t) {
        $busy = 0;
        foreach ($intervals as $iv) {
            if ($iv[0] <= $t && $iv[1] > $t) {
                $busy++;
            }
        }
        if ($busy >= $units) {
            return 'No quedan unidades libres de ese modelo en la web en esas fechas.';
        }
    }
    return null;
}

/** Candado por modelo para que dos pedidos de Andes no se pisen entre sí. */
function andes_sync_block_lock($idcar)
{
    global $wpdb;
    return (int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 10)', 'andes_vrc_car_' . (int) $idcar)) === 1;
}

function andes_sync_block_unlock($idcar)
{
    global $wpdb;
    $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', 'andes_vrc_car_' . (int) $idcar));
}

function andes_sync_block_days($first, $second)
{
    return max(1, (int) ceil(($second - $first) / 86400));
}

function andes_sync_block_custdata($in)
{
    if ($in['rental']) {
        $lines = ['Reserva cargada en Andes: se cambia o se cancela desde Andes, no acá.'];
        if ($in['name'] !== '') {
            $lines[] = 'Cliente: ' . $in['name'];
        }
    } else {
        $lines = ['BLOQUEO desde Andes (sin cliente)'];
        if ($in['note'] !== '') {
            $lines[] = 'Motivo: ' . $in['note'];
        }
    }
    if ($in['author'] !== '') {
        $lines[] = 'Cargado por: ' . $in['author'];
    }
    return implode("\n", $lines);
}

/** Nombre de la orden en el panel: el cliente de una reserva de Andes, o BLOQUEO. */
function andes_sync_block_nominative($in)
{
    return $in['rental'] && $in['name'] !== '' ? $in['name'] : 'BLOQUEO';
}

/** "Bloqueo creado" / "Reserva creada": textos del panel según qué es. */
function andes_sync_block_said($in, $verb)
{
    return $in['rental'] ? "Reserva {$verb}a" : "Bloqueo {$verb}o";
}

/** Línea del historial de la orden (lo que muestra el panel de VikRentCar). */
function andes_sync_block_history($idorder, $type, $descr)
{
    global $wpdb;
    $p = $wpdb->prefix . 'vikrentcar_';
    $wpdb->insert("{$p}orderhistory", [
        'idorder' => (int) $idorder,
        'dt'      => gmdate('Y-m-d H:i:s'),
        'type'    => $type,
        'descr'   => $descr,
    ]);
}

function andes_sync_block_error($code, $message, $status)
{
    return new WP_REST_Response(['code' => $code, 'message' => $message], $status);
}

/** POST /blocks — idempotente por `ref`: si ya existe la orden, la devuelve. */
function andes_sync_block_create(WP_REST_Request $request)
{
    global $wpdb;
    $p  = $wpdb->prefix . 'vikrentcar_';
    $in = andes_sync_block_input($request, true);
    if (is_wp_error($in)) {
        return $in;
    }
    $existing = andes_sync_block_find_by_ref($in['ref']);
    if ($existing) {
        return new WP_REST_Response(['orderId' => (int) $existing['id']], 200);
    }
    if (!andes_sync_block_lock($in['idcar'])) {
        return andes_sync_block_error('andes_busy', 'La web está ocupada con otro cambio de ese modelo. Probá de nuevo.', 503);
    }
    try {
        $conflict = andes_sync_block_conflict($in['idcar'], $in['carindex'], $in['first'], $in['second']);
        if ($conflict !== null) {
            return andes_sync_block_error('andes_unavailable', $conflict, 409);
        }
        $ok = $wpdb->insert("{$p}busy", [
            'idcar'      => $in['idcar'],
            'ritiro'     => $in['first'],
            'consegna'   => $in['second'],
            'realback'   => $in['second'] + andes_sync_turnover_seconds(),
            'stop_sales' => 0,
        ]);
        if (!$ok) {
            return andes_sync_block_error('andes_db', 'No se pudo guardar la ocupación en VikRentCar.', 500);
        }
        $idbusy = (int) $wpdb->insert_id;
        $order  = [
            'idbusy'     => $idbusy,
            'custdata'   => andes_sync_block_custdata($in),
            'ts'         => time(),
            'status'     => 'confirmed',
            'idcar'      => $in['idcar'],
            'days'       => andes_sync_block_days($in['first'], $in['second']),
            'ritiro'     => $in['first'],
            'consegna'   => $in['second'],
            'custmail'   => '',
            'sid'        => wp_generate_password(16, false, false),
            'nominative' => andes_sync_block_nominative($in),
            'adminnotes' => andes_sync_block_said($in, 'cargad') . " desde Andes: se cambia o se libera desde Andes, no acá.\n" . ANDES_SYNC_BLOCK_MARK . $in['ref'],
            'seen'       => 1,
        ];
        if ($in['carindex'] !== null) {
            $order['carindex'] = $in['carindex'];
        }
        if (!$wpdb->insert("{$p}orders", $order)) {
            $wpdb->delete("{$p}busy", ['id' => $idbusy]);
            return andes_sync_block_error('andes_db', 'No se pudo guardar la orden en VikRentCar.', 500);
        }
        $idorder = (int) $wpdb->insert_id;
        andes_sync_block_history($idorder, 'NB', andes_sync_block_said($in, 'cread') . ' desde Andes' . ($in['author'] !== '' ? ' por ' . $in['author'] : ''));
        return new WP_REST_Response(['orderId' => $idorder], 201);
    } finally {
        andes_sync_block_unlock($in['idcar']);
    }
}

/** PUT /blocks/{id} — nuevas fechas (y motivo) de un bloqueo de Andes. */
function andes_sync_block_update(WP_REST_Request $request)
{
    global $wpdb;
    $p  = $wpdb->prefix . 'vikrentcar_';
    $in = andes_sync_block_input($request, false);
    if (is_wp_error($in)) {
        return $in;
    }
    $row = andes_sync_block_order((int) $request['id'], $in['ref']);
    if (!$row) {
        return andes_sync_block_error('andes_not_found', 'No existe ese bloqueo en la web.', 404);
    }
    if ($row['status'] !== 'confirmed') {
        return andes_sync_block_error('andes_released', 'Ese bloqueo se canceló en la web.', 410);
    }
    $idcar = (int) $row['idcar'];
    if (!andes_sync_block_lock($idcar)) {
        return andes_sync_block_error('andes_busy', 'La web está ocupada con otro cambio de ese modelo. Probá de nuevo.', 503);
    }
    try {
        $carindex = $row['carindex'] !== null && (int) $row['carindex'] > 0 ? (int) $row['carindex'] : null;
        $conflict = andes_sync_block_conflict($idcar, $carindex, $in['first'], $in['second'], (int) $row['idbusy']);
        if ($conflict !== null) {
            return andes_sync_block_error('andes_unavailable', $conflict, 409);
        }
        $busy = [
            'ritiro'   => $in['first'],
            'consegna' => $in['second'],
            'realback' => $in['second'] + andes_sync_turnover_seconds(),
        ];
        $idbusy = (int) $row['idbusy'];
        if ($idbusy > 0 && $wpdb->get_var($wpdb->prepare("SELECT id FROM {$p}busy WHERE id = %d", $idbusy))) {
            $wpdb->update("{$p}busy", $busy, ['id' => $idbusy]);
        } else {
            $wpdb->insert("{$p}busy", array_merge($busy, ['idcar' => $idcar, 'stop_sales' => 0]));
            $idbusy = (int) $wpdb->insert_id;
        }
        $wpdb->update("{$p}orders", [
            'idbusy'   => $idbusy,
            'ritiro'   => $in['first'],
            'consegna' => $in['second'],
            'days'     => andes_sync_block_days($in['first'], $in['second']),
            'custdata' => andes_sync_block_custdata($in),
            'nominative' => andes_sync_block_nominative($in),
        ], ['id' => (int) $row['id']]);
        andes_sync_block_history((int) $row['id'], 'MB', andes_sync_block_said($in, 'cambiad') . ' desde Andes' . ($in['author'] !== '' ? ' por ' . $in['author'] : ''));
        return new WP_REST_Response(['orderId' => (int) $row['id']], 200);
    } finally {
        andes_sync_block_unlock($idcar);
    }
}

/** DELETE /blocks/{id}?ref=… — libera la unidad: lo mismo que cancelar en el panel. */
function andes_sync_block_delete(WP_REST_Request $request)
{
    global $wpdb;
    $p   = $wpdb->prefix . 'vikrentcar_';
    $ref = (string) $request->get_param('ref');
    $row = preg_match('/^[A-Za-z0-9_-]{6,64}$/', $ref) ? andes_sync_block_order((int) $request['id'], $ref) : null;
    if (!$row) {
        return andes_sync_block_error('andes_not_found', 'No existe ese bloqueo en la web.', 404);
    }
    if ($row['status'] === 'cancelled') {
        return new WP_REST_Response(['orderId' => (int) $row['id']], 200);
    }
    if ((int) $row['idbusy'] > 0) {
        $wpdb->delete("{$p}busy", ['id' => (int) $row['idbusy']]);
    }
    $wpdb->delete("{$p}tmplock", ['idorder' => (int) $row['id']]);
    $wpdb->query($wpdb->prepare("UPDATE {$p}orders SET idbusy = NULL, status = 'cancelled' WHERE id = %d", (int) $row['id']));
    $author = sanitize_text_field((string) $request->get_param('author'));
    andes_sync_block_history((int) $row['id'], 'CB', 'Bloqueo liberado desde Andes' . ($author !== '' ? ' por ' . $author : ''));
    return new WP_REST_Response(['orderId' => (int) $row['id']], 200);
}

/* ---------------------------------------------------------------------------
 * Órdenes de la web cambiadas desde Andes (v1.15.0)
 *
 * Andes es donde el equipo cambia las reservas: si mueve fechas o auto de una
 * orden que entró por la web, o la cancela, la orden de VikRentCar se
 * actualiza para que la web no venda un auto ocupado (ni bloquee uno libre).
 * Hace lo mismo que el panel (`updatebusy` / `removeorders`): ocupación en
 * `busy`, fechas, días, modelo, unidad e historial. El total es el de Andes
 * (decisión del dueño); si cambia el modelo, la tarifa (`idtar`) queda vacía
 * como cuando el panel cambia de auto. Nunca toca órdenes de Andes (marca
 * andes-block): esas van por /blocks.
 * -------------------------------------------------------------------------*/

/** Orden de la web (no de Andes) por id, o null. */
function andes_sync_web_order($id)
{
    global $wpdb;
    $p   = $wpdb->prefix . 'vikrentcar_';
    $row = $wpdb->get_row($wpdb->prepare(
        "SELECT id, idbusy, idcar, carindex, status, ritiro, consegna, order_total, adminnotes FROM {$p}orders WHERE id = %d",
        (int) $id
    ), ARRAY_A);
    if (!$row || andes_sync_block_ref_from_notes($row['adminnotes']) !== null) {
        return null;
    }
    return $row;
}

/** "13/12 10:00" de un timestamp de VikRentCar (hora de Mendoza guardada como unix). */
function andes_sync_order_when($ts)
{
    return gmdate('d/m H:i', (int) $ts);
}

/** PUT /orders/{id} — fechas, modelo/unidad y total de una orden de la web. */
function andes_sync_order_update(WP_REST_Request $request)
{
    global $wpdb;
    $p      = $wpdb->prefix . 'vikrentcar_';
    $b      = $request->get_json_params();
    $b      = is_array($b) ? $b : [];
    $first  = isset($b['startUnix']) ? (int) $b['startUnix'] : 0;
    $second = isset($b['endUnix']) ? (int) $b['endUnix'] : 0;
    $idcar  = isset($b['idcar']) ? (int) $b['idcar'] : 0;
    if ($first <= 0 || $second <= $first) {
        return andes_sync_block_error('andes_bad_input', 'Fechas inválidas', 400);
    }
    if ($idcar <= 0) {
        return andes_sync_block_error('andes_bad_input', 'idcar inválido', 400);
    }
    $carindex = isset($b['carindex']) && $b['carindex'] !== null && (int) $b['carindex'] > 0 ? (int) $b['carindex'] : null;
    $total    = isset($b['total']) && $b['total'] !== null && is_numeric($b['total']) && (float) $b['total'] >= 0 ? round((float) $b['total'], 2) : null;
    $author   = isset($b['author']) ? sanitize_text_field((string) $b['author']) : '';

    $row = andes_sync_web_order((int) $request['id']);
    if (!$row) {
        return andes_sync_block_error('andes_not_found', 'No existe esa orden en la web.', 404);
    }
    if ($row['status'] === 'cancelled') {
        return andes_sync_block_error('andes_released', 'Esa orden está cancelada en la web.', 410);
    }
    $oldcar = (int) $row['idcar'];
    // Candado de los dos modelos, siempre en el mismo orden.
    $cars   = array_values(array_unique([min($oldcar, $idcar), max($oldcar, $idcar)]));
    $locked = [];
    foreach ($cars as $c) {
        if (!andes_sync_block_lock($c)) {
            foreach ($locked as $l) {
                andes_sync_block_unlock($l);
            }
            return andes_sync_block_error('andes_busy', 'La web está ocupada con otro cambio de ese modelo. Probá de nuevo.', 503);
        }
        $locked[] = $c;
    }
    try {
        // Una orden pendiente (standby) todavía no ocupa el auto: solo cambian sus datos.
        $confirmed = $row['status'] === 'confirmed';
        $idbusy    = (int) $row['idbusy'];
        if ($confirmed) {
            $conflict = andes_sync_block_conflict($idcar, $carindex, $first, $second, $idbusy);
            if ($conflict !== null) {
                return andes_sync_block_error('andes_unavailable', $conflict, 409);
            }
            $busy = [
                'idcar'    => $idcar,
                'ritiro'   => $first,
                'consegna' => $second,
                'realback' => $second + andes_sync_turnover_seconds(),
            ];
            if ($idbusy > 0 && $wpdb->get_var($wpdb->prepare("SELECT id FROM {$p}busy WHERE id = %d", $idbusy))) {
                $wpdb->update("{$p}busy", $busy, ['id' => $idbusy]);
            } else {
                $wpdb->insert("{$p}busy", array_merge($busy, ['stop_sales' => 0]));
                $idbusy = (int) $wpdb->insert_id;
            }
        }
        $order = [
            'idcar'    => $idcar,
            'carindex' => $carindex,
            'ritiro'   => $first,
            'consegna' => $second,
            'days'     => andes_sync_block_days($first, $second),
        ];
        if ($confirmed) {
            $order['idbusy'] = $idbusy;
        }
        if ($idcar !== $oldcar) {
            $order['idtar'] = null;
        }
        if ($total !== null) {
            $order['order_total'] = $total;
        }
        if ($wpdb->update("{$p}orders", $order, ['id' => (int) $row['id']]) === false) {
            return andes_sync_block_error('andes_db', 'No se pudo guardar el cambio en VikRentCar.', 500);
        }
        $changes = [];
        if ((int) $row['ritiro'] !== $first || (int) $row['consegna'] !== $second) {
            $changes[] = 'fechas ' . andes_sync_order_when($row['ritiro']) . ' – ' . andes_sync_order_when($row['consegna'])
                . ' → ' . andes_sync_order_when($first) . ' – ' . andes_sync_order_when($second);
        }
        if ($idcar !== $oldcar) {
            $changes[] = 'modelo #' . $oldcar . ' → #' . $idcar;
        }
        $oldindex = $row['carindex'] !== null && (int) $row['carindex'] > 0 ? (int) $row['carindex'] : null;
        if ($carindex !== $oldindex) {
            $changes[] = 'unidad ' . ($oldindex ?? 'sin asignar') . ' → ' . ($carindex ?? 'sin asignar');
        }
        if ($total !== null && abs((float) $row['order_total'] - $total) >= 0.01) {
            $changes[] = 'total ' . number_format((float) $row['order_total'], 2, ',', '.') . ' → ' . number_format($total, 2, ',', '.');
        }
        andes_sync_block_history(
            (int) $row['id'],
            'MB',
            'Cambiada desde Andes' . ($author !== '' ? ' por ' . $author : '') . ($changes ? ': ' . implode('; ', $changes) : '')
        );
        return new WP_REST_Response(['orderId' => (int) $row['id']], 200);
    } finally {
        foreach ($locked as $l) {
            andes_sync_block_unlock($l);
        }
    }
}

/** DELETE /orders/{id}?author=… — cancela una orden de la web, igual que el panel. */
function andes_sync_order_cancel(WP_REST_Request $request)
{
    global $wpdb;
    $p   = $wpdb->prefix . 'vikrentcar_';
    $row = andes_sync_web_order((int) $request['id']);
    if (!$row) {
        return andes_sync_block_error('andes_not_found', 'No existe esa orden en la web.', 404);
    }
    if ($row['status'] === 'cancelled') {
        return new WP_REST_Response(['orderId' => (int) $row['id']], 200);
    }
    if ((int) $row['idbusy'] > 0) {
        $wpdb->delete("{$p}busy", ['id' => (int) $row['idbusy']]);
    }
    $wpdb->delete("{$p}tmplock", ['idorder' => (int) $row['id']]);
    $wpdb->query($wpdb->prepare("UPDATE {$p}orders SET idbusy = NULL, status = 'cancelled' WHERE id = %d", (int) $row['id']));
    $author = sanitize_text_field((string) $request->get_param('author'));
    andes_sync_block_history((int) $row['id'], 'CB', 'Cancelada desde Andes' . ($author !== '' ? ' por ' . $author : ''));
    return new WP_REST_Response(['orderId' => (int) $row['id']], 200);
}

/**
 * Precios por cantidad de días de un modelo, desde Andes (v1.17.0). Cuerpo:
 * `{ rates: [{ days, cost }], author }`, con `cost` = total de esos días.
 * Cambia el costo en todos los planes de precios de ese modelo, solo en las
 * filas que ya existen: no inserta ni borra (las órdenes guardan `idtar`, el
 * id de la fila, y la cantidad máxima de días la sigue decidiendo la web).
 * Devuelve `{ updated, missing }` (días que la web no tiene para ese modelo).
 */
function andes_sync_rates_update(WP_REST_Request $request)
{
    global $wpdb;
    $p     = $wpdb->prefix . 'vikrentcar_';
    $idcar = (int) $request['idcar'];
    $exists = $wpdb->get_var($wpdb->prepare("SELECT id FROM {$p}cars WHERE id = %d", $idcar));
    if (!$exists) {
        return andes_sync_block_error('andes_not_found', 'No existe ese modelo en la web.', 404);
    }
    $body  = $request->get_json_params();
    $rates = is_array($body) && isset($body['rates']) && is_array($body['rates']) ? $body['rates'] : null;
    if ($rates === null || count($rates) === 0 || count($rates) > 400) {
        return andes_sync_block_error('andes_bad_input', 'Faltan los precios.', 400);
    }
    $clean = [];
    foreach ($rates as $r) {
        $days = isset($r['days']) ? (int) $r['days'] : 0;
        $cost = isset($r['cost']) && is_numeric($r['cost']) ? round((float) $r['cost'], 2) : 0;
        if ($days < 1 || $days > 1000 || $cost <= 0) {
            return andes_sync_block_error('andes_bad_input', 'Precio inválido.', 400);
        }
        $clean[$days] = $cost;
    }

    $updated = 0;
    $missing = [];
    foreach ($clean as $days => $cost) {
        $have = (int) $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$p}dispcost WHERE idcar = %d AND days = %d",
            $idcar,
            $days
        ));
        if ($have === 0) {
            $missing[] = $days;
            continue;
        }
        $wpdb->query($wpdb->prepare(
            "UPDATE {$p}dispcost SET cost = %s WHERE idcar = %d AND days = %d",
            number_format($cost, 2, '.', ''),
            $idcar,
            $days
        ));
        $updated += $have;
    }

    return new WP_REST_Response(['idcar' => $idcar, 'updated' => $updated, 'missing' => $missing], 200);
}

/* -------------------------------------------------------------------------
 * Temporadas desde Andes (1.18.0)
 * ---------------------------------------------------------------------- */

/** Columnas de `seasons` que acepta PUT /seasons, con su valor por defecto. */
function andes_sync_season_columns()
{
    return [
        'type'             => 1,
        'from'             => null,
        'to'               => null,
        'diffcost'         => null,
        'idcars'           => '',
        'locations'        => 0,
        'spname'           => '',
        'wdays'            => '',
        'pickupincl'       => 0,
        'val_pcent'        => 2,
        'losoverride'      => '',
        'keepfirstdayrate' => 0,
        'roundmode'        => null,
        'year'             => null,
        'idprices'         => '',
        'promo'            => 0,
        'promotxt'         => '',
        'promodaysadv'     => null,
        'promominlos'      => 0,
        'promolastmin'     => 0,
        'promofinalprice'  => 0,
    ];
}

/** `diffcost` con 4 decimales (la primera vez): el % exacto para que el precio de 1 día dé justo en pesos. */
function andes_sync_seasons_widen_diffcost()
{
    global $wpdb;
    $p   = $wpdb->prefix . 'vikrentcar_';
    $col = $wpdb->get_row("SHOW COLUMNS FROM {$p}seasons LIKE 'diffcost'", ARRAY_A);
    if (!$col) {
        return false;
    }
    if (stripos((string) $col['Type'], 'decimal(12,4)') === 0) {
        return true;
    }
    return $wpdb->query("ALTER TABLE {$p}seasons MODIFY `diffcost` decimal(12,4) DEFAULT NULL") !== false;
}

/** Valida y normaliza una fila: devuelve las columnas listas para insertar o un texto con el error. */
function andes_sync_season_clean($r, $car_ids)
{
    if (!is_array($r)) {
        return 'Fila inválida.';
    }
    $out = andes_sync_season_columns();
    foreach ($out as $col => $default) {
        if (array_key_exists($col, $r)) {
            $out[$col] = $r[$col];
        }
    }
    $type = (int) $out['type'];
    $vp   = (int) $out['val_pcent'];
    if (!in_array($type, [1, 2], true) || !in_array($vp, [1, 2], true)) {
        return 'Tipo de temporada inválido.';
    }
    $year_s = 366 * 86400;
    if (!is_numeric($out['from']) || !is_numeric($out['to']) || $out['from'] < 0 || $out['to'] < 0 || $out['from'] > $year_s || $out['to'] > $year_s) {
        return 'Fechas de temporada inválidas.';
    }
    if (!is_numeric($out['diffcost']) || $out['diffcost'] < 0 || $out['diffcost'] > 100000) {
        return 'Porcentaje de temporada inválido.';
    }
    if ($out['year'] !== null && $out['year'] !== '' && ((int) $out['year'] < 2000 || (int) $out['year'] > 2100)) {
        return 'Año de temporada inválido.';
    }
    // idcars: lista de ids (lo que arma Andes) o "-8-,-5-," (la foto, tal cual).
    $ids = [];
    if (is_array($out['idcars'])) {
        $ids = array_map('intval', $out['idcars']);
    } elseif (preg_match_all('/-(\d+)-/', (string) $out['idcars'], $m)) {
        $ids = array_map('intval', $m[1]);
    }
    if (count($ids) === 0) {
        return 'Temporada sin modelos.';
    }
    foreach ($ids as $id) {
        if (!isset($car_ids[$id])) {
            return 'Temporada con un modelo que no existe en la web (' . $id . ').';
        }
    }
    $allowed_round = [null, '', 'PHP_ROUND_HALF_UP', 'PHP_ROUND_HALF_DOWN', 'PHP_ROUND_HALF_EVEN', 'PHP_ROUND_HALF_ODD'];
    if (!in_array($out['roundmode'], $allowed_round, true)) {
        return 'Redondeo inválido.';
    }
    $nullable_int = function ($v) {
        return ($v === null || $v === '') ? null : (int) $v;
    };
    return [
        'type'             => $type,
        'from'             => (int) $out['from'],
        'to'               => (int) $out['to'],
        'diffcost'         => number_format((float) $out['diffcost'], 4, '.', ''),
        'idcars'           => implode('', array_map(function ($id) { return '-' . $id . '-,'; }, array_values(array_unique($ids)))),
        'locations'        => (int) $out['locations'],
        'spname'           => mb_substr((string) $out['spname'], 0, 64),
        'wdays'            => mb_substr((string) $out['wdays'], 0, 16),
        'pickupincl'       => (int) $out['pickupincl'] ? 1 : 0,
        'val_pcent'        => $vp,
        'losoverride'      => mb_substr((string) $out['losoverride'], 0, 512),
        'keepfirstdayrate' => (int) $out['keepfirstdayrate'] ? 1 : 0,
        'roundmode'        => ($out['roundmode'] === '' ? null : $out['roundmode']),
        'year'             => $nullable_int($out['year']),
        'idprices'         => mb_substr((string) $out['idprices'], 0, 256),
        'promo'            => (int) $out['promo'] ? 1 : 0,
        'promotxt'         => (string) $out['promotxt'],
        'promodaysadv'     => $nullable_int($out['promodaysadv']),
        'promominlos'      => (int) $out['promominlos'],
        'promolastmin'     => (int) $out['promolastmin'],
        'promofinalprice'  => (int) $out['promofinalprice'] ? 1 : 0,
    ];
}

/**
 * PUT /seasons — reemplaza TODAS las temporadas de VikRentCar por las que
 * manda Andes (`{ seasons: [...], author }`), en una sola transacción: si una
 * fila es inválida o falla una inserción, la web queda como estaba. Una lista
 * vacía deja la web sin temporadas.
 */
function andes_sync_seasons_replace(WP_REST_Request $request)
{
    global $wpdb;
    $p    = $wpdb->prefix . 'vikrentcar_';
    $body = $request->get_json_params();
    $rows = is_array($body) && isset($body['seasons']) && is_array($body['seasons']) ? $body['seasons'] : null;
    if ($rows === null || count($rows) > 3000) {
        return andes_sync_block_error('andes_bad_input', 'Faltan las temporadas.', 400);
    }

    $car_ids = [];
    foreach ((array) $wpdb->get_col("SELECT id FROM {$p}cars") as $id) {
        $car_ids[(int) $id] = true;
    }
    $clean = [];
    foreach (array_values($rows) as $i => $r) {
        $row = andes_sync_season_clean($r, $car_ids);
        if (is_string($row)) {
            return andes_sync_block_error('andes_bad_input', $row . ' (fila ' . ($i + 1) . ')', 400);
        }
        $clean[] = $row;
    }

    if (!andes_sync_seasons_widen_diffcost()) {
        return andes_sync_block_error('andes_db', 'No se pudo preparar la tabla de temporadas (diffcost a 4 decimales).', 500);
    }

    $wpdb->query('START TRANSACTION');
    $deleted = $wpdb->query("DELETE FROM {$p}seasons");
    if ($deleted === false) {
        $wpdb->query('ROLLBACK');
        return andes_sync_block_error('andes_db', 'No se pudieron borrar las temporadas.', 500);
    }
    foreach ($clean as $row) {
        $formats = [];
        foreach ($row as $v) {
            $formats[] = is_int($v) ? '%d' : '%s';
        }
        if ($wpdb->insert("{$p}seasons", $row, $formats) === false) {
            $error = $wpdb->last_error;
            $wpdb->query('ROLLBACK');
            return andes_sync_block_error('andes_db', 'No se pudo guardar una temporada: ' . $error, 500);
        }
    }
    $wpdb->query('COMMIT');

    return new WP_REST_Response(['deleted' => (int) $deleted, 'inserted' => count($clean)], 200);
}

/* -------------------------------------------------------------------------
 * v1.19.0 — Dólar de la web (Andes → mdz-fx)
 * ---------------------------------------------------------------------- */

define('ANDES_SYNC_FX_OPTION', 'andes_sync_pricing_fx');

/**
 * Dólar de precios de Andes y aviso de retiros lejanos, o null si Andes todavía
 * no mandó nada. ['rate' => float (pesos por USD), 'notice_enabled' => bool,
 * 'notice_days' => int, 'updated_at' => int (unix), 'author' => string]
 */
function andes_sync_pricing_fx()
{
    $v = get_option(ANDES_SYNC_FX_OPTION);
    if (!is_array($v) || empty($v['rate']) || (float) $v['rate'] <= 0) {
        return null;
    }
    return [
        'rate'           => (float) $v['rate'],
        'notice_enabled' => !empty($v['notice_enabled']),
        'notice_days'    => isset($v['notice_days']) ? (int) $v['notice_days'] : 30,
        'updated_at'     => isset($v['updated_at']) ? (int) $v['updated_at'] : 0,
        'author'         => isset($v['author']) ? (string) $v['author'] : '',
    ];
}

function andes_sync_fx_get(WP_REST_Request $request)
{
    return new WP_REST_Response(['fx' => andes_sync_pricing_fx()], 200);
}

function andes_sync_fx_put(WP_REST_Request $request)
{
    $b = $request->get_json_params();
    $b = is_array($b) ? $b : [];
    $rate = isset($b['rate']) && is_numeric($b['rate']) ? (float) $b['rate'] : 0.0;
    if ($rate < 1 || $rate > 10000000) {
        return andes_sync_block_error('andes_bad_input', 'Dólar inválido.', 400);
    }
    if (!isset($b['notice_enabled']) || !is_bool($b['notice_enabled'])) {
        return andes_sync_block_error('andes_bad_input', 'Falta notice_enabled (true o false).', 400);
    }
    $days = isset($b['notice_days']) && is_numeric($b['notice_days']) ? (int) $b['notice_days'] : 0;
    if ($days < 1 || $days > 365 || (string) $days !== (string) $b['notice_days']) {
        return andes_sync_block_error('andes_bad_input', 'Los días del aviso van de 1 a 365.', 400);
    }
    $author = isset($b['author']) && is_string($b['author']) ? sanitize_text_field(substr($b['author'], 0, 120)) : '';
    $value = [
        'rate'           => round($rate, 4),
        'notice_enabled' => $b['notice_enabled'],
        'notice_days'    => $days,
        'updated_at'     => time(),
        'author'         => $author,
    ];
    update_option(ANDES_SYNC_FX_OPTION, $value, true);
    return new WP_REST_Response(['ok' => true, 'fx' => andes_sync_pricing_fx()], 200);
}
