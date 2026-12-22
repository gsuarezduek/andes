# Andes Sync — mu-plugin de WordPress (Fase 5)

Expone las reservas de VikRentCar por REST (solo lectura, con token) para que
la app **Andes** las sincronice **sin abrir el MySQL a internet**. Este es el
"Plan B" recomendado en `docs/wordpress-mapping.md`.

## Por qué

Durante el descubrimiento (Fase 0) se abrió el "Remote MySQL" de Hostinger a
cualquier IP (`%`), lo que expone la base de WordPress (con datos personales de
clientes) a internet. Con este plugin, Andes habla con WordPress por **HTTPS +
token** y el puerto MySQL (3306) puede volver a estar **cerrado**.

## Instalación

Se puede instalar de dos formas. Como **plugin normal** aparece en
**VikRentCar → Andes Sync** (recomendado si querés usar los toggles de datos
compartidos, v1.2.0). Como **mu-plugin** no se puede desactivar por accidente.

Desde v1.11.1 la pantalla de ajustes vive dentro del menú **VikRentCar**. Si
VikRentCar no está activo, vuelve a **Ajustes → Andes Sync**. La URL vieja
(`options-general.php?page=andes-sync`) redirige sola a la nueva.

1. Elegí una:
   - **Plugin normal:** subí `andes-sync.php` (o el `.zip`) a
     `wp-content/plugins/` y activalo desde **Plugins**. Vas a ver el menú
     **VikRentCar → Andes Sync**.
   - **mu-plugin:** subí `andes-sync.php` a `wp-content/mu-plugins/andes-sync.php`.
     Si la carpeta `mu-plugins/` no existe, creala. Los *must-use plugins* se
     activan solos y no se pueden desactivar desde el panel (la pantalla de
     ajustes igual aparece).
2. Definí el token en `wp-config.php` (antes de `/* That's all, stop editing! */`):

   ```php
   define('ANDES_SYNC_TOKEN', 'pegá-acá-un-secreto-largo-y-aleatorio');
   ```

3. Probá que responde (reemplazá el dominio y el token):

   ```bash
   curl -H "X-Andes-Token: TU_TOKEN" \
        "https://mdzrentacar.com/wp-json/andes/v1/cars"
   ```

   Debe devolver `{"cars":[...]}`. Si devuelve 401 el token no coincide; si 503
   falta definir `ANDES_SYNC_TOKEN`.

4. En Andes (Railway), configurá:

   ```
   WP_REST_URL   = https://mdzrentacar.com/wp-json/andes/v1
   WP_REST_TOKEN = el mismo valor que ANDES_SYNC_TOKEN
   ```

   Con `WP_REST_URL` seteado, Andes usa REST y **deja de usar** el MySQL directo.

5. **Cerrá el "Remote MySQL"** en hPanel de Hostinger (quitá el `%`, dejá solo
   `localhost`). El plugin sigue funcionando porque corre dentro de WordPress.

## Endpoints

| Método | Ruta | Devuelve |
|---|---|---|
| GET | `/wp-json/andes/v1/bookings?from=<unix>&to=<unix>&include_standby=0` | `{ bookings: RawBooking[] }` |
| GET | `/wp-json/andes/v1/cars` | `{ cars: RawCar[] }` (incluye `baseDailyRate`, v1.1.0; `characteristics` y `categories` con los nombres de las características y categorías del modelo, v1.11.0: Andes saca de ahí la caja y el SUV) |
| GET | `/wp-json/andes/v1/rates` | `{ rates: [{ idcar, days, cost }] }` (v1.16.0): la tabla `dispcost` entera, el costo TOTAL de alquilar N días cada modelo (el plan de precios más barato). Grupo "Tarifa y temporadas"; apagado → `rates: null`. Andes la muestra en Vehículos → Tarifas |
| PUT | `/wp-json/andes/v1/rates/<idcar>` | (v1.17.0, token de escritura) `{ rates: [{ days, cost }], author }` → `{ idcar, updated, missing }`. Cambia `cost` en todos los planes de precios de ese modelo, solo en las filas que ya existen (no crea ni borra: las órdenes guardan `idtar`). Lo usa Andes para que la tabla siga la regla de alquiler largo |
| GET | `/wp-json/andes/v1/seasons` | `{ seasons: RawSeason[] }` (v1.1.0, ajustes de tarifa por temporada; desde v1.18.0 incluye los descuentos, `type` 2, con `diffPercent` negativo). Con `?raw=1` (v1.18.0): `{ seasons, raw: true }` con todas las columnas de `seasons`, aunque la tarifa no se comparta: es la foto que guarda Andes antes de publicar |
| PUT | `/wp-json/andes/v1/seasons` | (v1.18.0, token de escritura) `{ seasons: [...], author }` → `{ deleted, inserted }`. Reemplaza **todas** las temporadas de VikRentCar en una transacción (InnoDB): si una fila es inválida (fechas, %, un modelo que no existe) o falla una inserción, la web queda como estaba. `idcars` como lista de ids o `"-8-,-5-,"`. La primera vez pasa `diffcost` a `decimal(12,4)`. Lo usan «Publicar en la web» y «Restaurar» de los precios en USD (v268) |
| GET | `/wp-json/andes/v1/fx` | (v1.19.0) `{ fx: { rate, notice_enabled, notice_days, updated_at, author } \| null }`: el dólar de la web y el aviso de retiros lejanos que mandó Andes |
| PUT | `/wp-json/andes/v1/fx` | (v1.19.0, token de escritura) `{ rate, notice_enabled, notice_days, author }` → `{ ok, fx }`. Guarda la opción `andes_sync_pricing_fx` (no toca tablas de VikRentCar). La lee `mdz-fx` 1.1.0 (v273) |
| GET | `/wp-json/andes/v1/optionals` | `{ optionals: RawOptional[] }` (v1.4.0, catálogo de opcionales: packs de km, mejora de seguro) |
| GET | `/wp-json/andes/v1/payments` | `{ gateways, seenNames }` (v1.8.0, métodos de pago de `gpayments` con su estado publicado + cada `"id=Nombre"` visto en las órdenes; Andes muestra solo los activos y detecta renombres). v1.9.0: cada método trae `priceAdjustment` `{ value, unit }` (descuento/recargo que VikRentCar aplica al total; `value` negativo = descuento) o `null` |
| GET | `/wp-json/andes/v1/receipts/<id>` | (v1.12.0) El archivo de un comprobante de pago (JPG, PNG, WEBP o PDF) que el cliente subió en la página de la orden. Lo sirve el módulo MDZ-RECEIPTS del VikRentCar de MDZ; sin ese módulo, 404. Además, cada orden de `/bookings` trae `receipts: [{ id, ts, mime, locked }]`. Grupo Económico |
| GET | `/wp-json/andes/v1/places` | `{ places, fees, carPlaces }` (v1.10.0): lugares de retiro/devolución, costos por lugar (`locfees`: par retiro→devolución, `daily`, `invert`, `anyOneway`, `losOverride` por cantidad de días, `taxPercent` = IVA que la web suma encima) y lugares habilitados por modelo (`cars.idplace/idretplace`, lista vacía = todos). Grupo "Tarifa y temporadas"; apagado → `places: null`. Andes lo usa para el traslado del presupuestador |

### Escritura: bloqueos de autos (v1.13.0)

La única escritura del plugin. La usa Andes cuando alguien bloquea un auto
(service, uso propio, préstamo…) desde el Calendario.

| Método | Ruta | Hace |
|---|---|---|
| POST | `/wp-json/andes/v1/blocks` | Cuerpo `{ ref, idcar, carindex, startUnix, endUnix, note, author }`. Crea una orden **confirmada sin cliente** atada a la unidad (`carindex`), con su fila en `busy` (`stop_sales = 0`), como cuando el equipo carga una reserva a mano para bloquear. No usa el "cierre" de VikRentCar (`stop_sales = 1`), que cierra **todas** las unidades del modelo. Idempotente por `ref`. Responde `201 { orderId }`, o `409` si la web tiene la unidad ocupada, el modelo cerrado o sin unidades libres (incluye los pagos en curso de `tmplock`) |
| PUT | `/wp-json/andes/v1/blocks/<id>` | Cuerpo `{ ref, startUnix, endUnix, note, author }`. Cambia las fechas (orden + `busy`). `409` si choca, `410` si la orden ya está cancelada (Andes la vuelve a crear) |
| DELETE | `/wp-json/andes/v1/blocks/<id>?ref=…` | Libera la unidad igual que cancelar en el panel: borra la fila de `busy` y deja la orden `cancelled` |

- Solo tocan órdenes con la marca `andes-block:<ref>` en `adminnotes`: una
  reserva real no se puede cambiar ni cancelar por acá (404).
- Cada cambio queda en el historial de la orden (`orderhistory`: NB, MB, CB).
- El choque se mide contra la devolución real (`consegna`), sin el margen de
  `hoursmorecaravail`, igual que el equipo en el wp-admin; la fila de `busy`
  sí guarda el margen en `realback`, así la web lo respeta después.
- `/bookings` trae `andesBlockId` (estructural) en esas órdenes: el sync de
  Andes nunca las importa como reservas.
- **Reservas manuales de Andes (v1.14.0):** las mismas rutas ocupan el auto
  de una reserva cargada en Andes, para que no haya que cargarla también en
  VikRentCar. El cuerpo agrega `kind: "rental"` y `name` (el cliente): la
  orden lleva ese nombre en vez de BLOQUEO y el texto «Reserva cargada en
  Andes». Si cambia el auto, Andes cancela la orden y crea otra. Con 1.13.0
  funciona igual, solo que la orden se ve como BLOQUEO.
- **Órdenes de la web cambiadas en Andes (v1.15.0):** cuando en Andes se
  cambian las fechas o el auto de una reserva que entró por la web, o se
  cancela con «Cancelar también en la web», Andes lo manda a la orden
  original:
  - `PUT /orders/{id}` con `startUnix`, `endUnix`, `idcar`, `carindex` (o
    `null`), `total` (o `null` = no se toca) y `author`. Hace lo mismo que
    editar la orden en el wp-admin: mueve la fila de `busy` (con el margen
    de `hoursmorecaravail` en `realback`), actualiza días, fechas, modelo y
    unidad, borra la tarifa (`idtar`) si cambia el modelo y escribe el
    historial «MB». En órdenes confirmadas rechaza (409) si no quedan
    unidades libres.
  - `DELETE /orders/{id}?author=…`: cancela como el wp-admin (borra `busy` y
    `tmplock`, `status = cancelled`, historial «CB»). Repetirlo no hace nada.
  - No manda emails al cliente ni toca pagos. Rechaza las órdenes de Andes
    (`andes-block:`), que van por `/blocks`.

**Requiere otro token**, solo para escribir, en `wp-config.php`:

```php
define('ANDES_SYNC_WRITE_TOKEN', 'otro-secreto-largo-y-aleatorio');
```

Y en Andes (Railway) `WP_REST_WRITE_TOKEN` con el mismo valor. Solo se acepta
por el header `X-Andes-Token`, nunca por `?token=`. Sin la constante, la
escritura responde 503 y los bloqueos quedan solo en Andes ("No se pudo
bloquear en la web"), sin romper nada.

Todos los de lectura requieren el header `X-Andes-Token` (o `?token=`). `from`/`to` son la
ventana en Unix segundos; Andes la calcula sola (hoy−2d … hoy+60d por defecto).

**v1.1.0** agrega la tarifa por día del auto: `/cars` trae `baseDailyRate`
(precio de 1 día de `wp_vikrentcar_dispcost`) y `/seasons` expone las temporadas
de porcentaje (`wp_vikrentcar_seasons`). Andes calcula la tarifa vigente. Si tu
mu-plugin es v1.0.0, Andes lo tolera (la ficha muestra "—" hasta redesplegar).

La forma de `RawBooking` / `RawCar` está en `src/lib/sync/types.ts`. El SQL del
plugin espeja el del adaptador MySQL (`src/lib/sync/mysql-source.ts`).

## Qué datos se comparten (toggles, v1.2.0)

En **VikRentCar → Andes Sync** podés elegir qué grupos de datos comparte el plugin.
Los **estructurales** van siempre (sin ellos el sync no funciona):
`wpBookingId, status, idcar, carindex, startUnix, endUnix`.

Grupos apagables (todos ON por defecto):

| Grupo | Campos |
|---|---|
| Cliente (datos personales) | `clientName, clientEmail, clientPhone, clientDocNumber, clientCountry` |
| Económico | `orderTotal, totpaid (pagado), carCost, optionals` + catálogo `/optionals`, `paymentMethod` + métodos de pago `/payments` |
| Texto libre de la reserva | `custData` |
| Extras de la reserva | `createdUnix, days, lang, carName, pickupPlace, returnPlace` |
| Tarifa y temporadas | `baseDailyRate` en `/cars` y el endpoint `/seasons` |

Un grupo apagado se envía como `null` (o, para tarifa/temporadas, el endpoint
queda vacío y la ficha del auto muestra "—"). Andes tolera todos estos como
nulos; si apagás **Cliente**, usa el placeholder "Sin nombre" para el contrato.

## Seguridad

- **Lectura:** los endpoints `GET` solo hacen `SELECT` sobre `wp_vikrentcar_*`.
- **Escritura (v1.13.0):** solo los bloqueos de autos, con su propio token
  (`ANDES_SYNC_WRITE_TOKEN`) y solo sobre órdenes marcadas como bloqueo de
  Andes. Excepción a "solo lectura" autorizada por el dueño (v198).
- **Token:** compara con `hash_equals` (tiempo constante). Sin token definido no
  expone nada (503).
- Serví siempre por HTTPS. Rotá el token cambiándolo en los dos lados a la vez.

## mdz-fx (un solo dólar en la web, v273)

Plugin aparte (`wordpress-plugin/mdz-fx/`, zip `mdz-fx.zip` armado comprimiendo
la **carpeta**). Desde 1.1.0:

- `mdz_fx_ars_per('USD')` devuelve el dólar que manda Andes (opción
  `andes_sync_pricing_fx`, por `PUT /fx` de andes-sync 1.19.0). Si Andes todavía
  no mandó nada, el blue de venta de dolarapi.com. El real va cruzado por ese
  dólar. Lo usa el override del paso de pago (`mdz_fx_from_ars`).
- Conversor de moneda de VikRentCar: hook `vikrentcar_get_conversion_rate`
  (evento `onGetConversionRateVikRentCar`, antes que la caché de la sesión).
  ARS→USD con el dólar de Andes; las demás monedas, cruzadas por el dólar con
  el proveedor de VikRentCar.
- Aviso «el precio está fijado en dólares» en la búsqueda (`task=search`), los
  extras (`showprc`) y el paso de pago (`oconfirm`) cuando el retiro es en más
  de N días (lo prende Andes). Va debajo de la barra de pasos
  (`.vrcstepsbarcont`), en el idioma de la página (es/en/pt).

## Snippet de PayPal en USD (Code Snippets, v273)

`code-snippets/mdz-paypal-usd.php` es el snippet 90 «MDZ — PayPal Checkout USD»
(copiado de la web el 21/12/2026) con dos cambios: la cotización sale de
`mdz_fx_ars_per('USD')` (sin mdz-fx, el oficial de antes) y los textos para el
cliente ya no dicen «oficial». Se instala pegándolo en **Fragmentos de código →
snippet 90** (reemplaza todo el código). No guarda claves: las lee del medio de
pago de VikRentCar.

