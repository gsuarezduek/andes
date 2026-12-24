# Mapeo VikRentCar → Andes

> **Estado: VERIFICADO contra la instalación real** (Fase 0, 2026-07).
> Base: **MariaDB 11.8.8**, host `srv552.hstgr.io`, esquema `u868531572_id8bM`.
> Prefijo de tablas: **`wp_vikrentcar_`**. Acceso usado: usuario MySQL de solo
> lectura vía "Remote MySQL" de Hostinger.
>
> Este documento es la fuente de verdad del mapeo para el worker de sync (Fase 5).

## Acceso y seguridad

- **Verificación (Fase 0):** hecha con usuario **read-only** de Hostinger.
- **Regla dura (CLAUDE.md):** contra WordPress, **solo `SELECT`**. Nunca escribir,
  nunca importar el esquema de WP a Prisma. **Única excepción (v198, autorizada
  por el dueño):** los bloqueos de autos y, desde v201, la ocupación de las
  reservas manuales de Andes, que escribe andes-sync (no Andes) con su propio
  token, solo sobre órdenes marcadas `andes-block:` en `adminnotes`. Desde
  v216 (andes-sync 1.15.0), también las fechas, el auto, el total y la
  cancelación de una orden de la web que se cambió en Andes (`/orders/{id}`).
  Desde v221 (andes-sync 1.17.0), el costo de la tabla de precios por días
  (`dispcost`), con la regla de alquiler largo y solo si se prende en Tarifas.
- ✅ **Resuelto en Fase 5 (Plan B REST):** se implementó el mu-plugin
  `wordpress-plugin/andes-sync.php`, que expone las órdenes por REST (HTTPS +
  token, solo lectura). Andes lo consume vía `WP_REST_URL`/`WP_REST_TOKEN`
  (`src/lib/sync/rest-source.ts`). **Con esto el "Remote MySQL" se puede cerrar**
  (quitar el `%`, dejar solo `localhost`). El adaptador MySQL directo
  (`mysql-source.ts`) queda solo para pruebas locales contra datos reales.
  - ⚠️ **Acción pendiente del dueño:** instalar el mu-plugin, definir
    `ANDES_SYNC_TOKEN` en `wp-config.php`, setear las variables en Railway y
    **cerrar el Remote MySQL**. Instrucciones en `wordpress-plugin/README.md`.

## Tablas presentes

Existen 35 tablas `wp_vikrentcar_*`. Relevantes para Andes:

| Tabla | Filas | Uso |
|---|---:|---|
| `wp_vikrentcar_orders` | 2204 | La reserva → `rentals` |
| `wp_vikrentcar_customers` | 857 | Datos estructurados del cliente |
| `wp_vikrentcar_customers_orders` | 556 | Join orden↔cliente |
| `wp_vikrentcar_cars` | 14 | Modelos → seed de `vehicles` |
| `wp_vikrentcar_categories` | 5 | Categorías (referencia) |
| `wp_vikrentcar_places` | 7 | Lugares de retiro/devolución. v143: catálogo completo (`id, name, ordering`) por `/places` → `WpPlace` |
| `wp_vikrentcar_locfees` | ? | Costo de traslado por par retiro→devolución (`from, to, daily, cost, idiva, invert, losoverride` `"días:costo_"`, `any_oneway`) → `WpLocationFee` (plugin v1.10.0). IVA: si `config.ivainclusa` = 0 se suma `iva.aliq`. **Columnas tomadas del código fuente de VikRentCar, sin verificar contra la base real.** Los lugares de cada modelo salen de `cars.idplace`/`idretplace` (`"1;3;"`, vacío = todos) → `WpCarPlaces` |
| `wp_vikrentcar_busy` | 2062 | Ocupación; `realback` = devolución real |
| `wp_vikrentcar_orderhistory` | 3223 | Eventos de la orden → sync incremental |
| `wp_vikrentcar_gpayments` | ? | Métodos de pago (`id, name, published`) → `wp_payment_methods.active` (plugin v1.8.0, `/payments`). **Columnas sin verificar contra la base real**: si no existe `published`, el plugin toma como activo todo lo que está en la tabla. `orders.idpayment` guarda `"id=Nombre"` como snapshot, por eso un renombre deja el nombre viejo en las órdenes anteriores. **v1.9.0:** también `charge` (valor), `ch_disc` (1 = recargo, 2 = descuento) y `val_pcent` (1 = monto fijo, 2 = porcentaje) → `wp_payment_methods.price_adjustment_value/unit` (con signo: negativo = descuento). VikRentCar lo aplica al total de la orden al pagar con ese método (`site/controller.php`, `notifypayment`). Columnas tomadas del código fuente de VikRentCar (`sql/install.mysql.utf8.sql`), no de la base real: si no existieran, el plugin no informa el ajuste y Andes conserva lo que tenía. |

## `wp_vikrentcar_orders` (esquema real)

Columnas verificadas (las relevantes; hay más de pagos/impuestos que no usamos):

| Columna | Tipo real | Nullable | → Andes / notas |
|---|---|---|---|
| `id` | int unsigned | no | `rentals.wp_booking_id` |
| `status` | varchar(128) | sí | Valores reales: **`confirmed` / `cancelled` / `standby`** |
| `idcar` | int(10) | sí | mapeo → `vehicles.wp_car_id` |
| `carindex` | int(5) | sí | mapeo → `vehicles.wp_car_index`. **NULL frecuente** (ver abajo) |
| `ritiro` | int(10) | sí | **Unix segundos** → `rentals.start_at` (UTC) |
| `consegna` | int(10) | sí | **Unix segundos** → `rentals.end_at` (UTC) |
| `ts` | int(11) | sí | **Unix segundos**, fecha de creación. **No hay columna de "modificado".** |
| `days` | int(10) | sí | días de alquiler |
| `lang` | varchar(16) | sí | preselecciona idioma. Valores: `null`, `es-AR`, `es-ES`, `en-US` |
| `nominative` | varchar(64) | sí | **nombre del cliente** — fallback cuando no hay `customers` |
| `custmail` | varchar(128) | sí | email — fallback |
| `phone` | varchar(32) | sí | teléfono — fallback |
| `custdata` | text | sí | **info de la reserva (texto libre del staff)** → `rentals.booking_note`. Ver abajo. |
| `idplace` | int(10) | sí | lugar de retiro → `places` |
| `idreturnplace` | int(10) | sí | lugar de devolución → `places` |
| `idbusy` | int(10) | sí | vínculo a `busy` (ocupación) |
| `country` | varchar(5) | sí | país |
| `car_cost` | decimal(12,2) | sí | tarifa del auto (sin extras). `car_cost/days` → `rentals.booking_price_per_day`. **Cobertura ~24%.** |
| `order_total` | decimal(12,2) | sí | total con extras → `rentals.booking_total` (referencia). Cobertura ~95%. |
| `totpaid` | decimal(12,2) | sí | pagado/anticipo → `rentals.booking_paid`. **Precarga la "Seña" en la entrega.** Cobertura baja hoy (~8% en ventana) pero crece con el cobro online (Andes Pay Stripe). Sin cobro en Andes. |
| `country` | varchar(5) | sí | país del cliente → `rentals.client_country` (se muestra en el acta). Cobertura ~24%. |
| `idpayment` | varchar(128) | sí | método de pago, formato `"id=Nombre"` (ej. `"8=Stripe"`) → `rentals.booking_payment_method` (solo el nombre; se muestra en el detalle). ~25% cobertura. **`paymentlog` NO se importa** (datos de tarjeta). |
| `idtar` | int(10) | sí | id de tarifa aplicada (no usado) |
| `adminnotes` | text | sí | notas del admin en el plugin |
| `coupon` | varchar | sí | **Formato real verificado:** `"%desc;montoDesc;CODIGO"` (ej. `"10;23000;MDZLOVER"`), no solo el código. Andes extrae únicamente el código (`couponCode`/`andes_sync_coupon_code()`, último segmento) → `rentals.booking_coupon_code` (v84). Solo referencia, no aplica ningún descuento automático. Cobertura sin medir. |

### Datos económicos → precarga de condiciones (Fase 6)

Verificado sobre la **ventana de sync** (hoy−2d…hoy+60d, ~21 órdenes confirmadas):

| Dato | Columna | Cobertura | → Andes |
|---|---|---:|---|
| Cantidad de días | `days` | **100%** | `rentals.booking_days` |
| Info de la reserva | `custdata` | **100%** | `rentals.booking_note` (se muestra al empleado en la entrega) |
| Total de la reserva | `order_total` | ~95% | `rentals.booking_total` (referencia; incluye extras) |
| Precio por día limpio | `car_cost / days` | **~24%** | `rentals.booking_price_per_day` (precarga `dailyRate` cuando existe) |

- **`custdata` es texto libre heterogéneo**, no parseable de forma confiable: a veces es el
  formulario del cliente (`Nombre:/Apellido:/Telefono:/…`), a veces notas operativas del staff
  con hora de retiro, precio pactado y forma de pago (ej.
  `"9hs Araceli x 5 dias a $75.000 + mejora de seguro a $20.000 x dia"`). Se trae **crudo** y se
  muestra al empleado en el paso "Datos" de la entrega; **no** va al acta del cliente.
- **No existe una tarifa diaria estructurada y confiable** para la mayoría de las reservas: `car_cost`
  está cargado en ~24%. Cuando falta, el empleado completa el precio por día leyendo el `custdata`.
- El sync **nunca pisa** `rentals.pricing` (condiciones del contrato que carga el empleado). Solo
  escribe los campos `booking_*` (hechos de la reserva). La "hora extra" del contrato se expresa como
  **% de la tarifa diaria** (`ConditionSettings.extraHourPercent`), configurable en Configuración.

### Tarifa por día del auto (ficha del auto) — `dispcost` + `seasons`

> **v220:** además de `days = 1`, Andes copia la tabla `dispcost` entera (`/rates`, andes-sync 1.16.0) en `WpCarRate` para Vehículos → Tarifas. Según el dueño, MDZ carga precios distintos por cantidad de días.
> **v221:** con la llave prendida en Tarifas, Andes **escribe** `dispcost.cost` (andes-sync 1.17.0, `PUT /rates/{idcar}`) desde el precio de 1 día y la regla de alquiler largo; solo filas existentes, nunca inserta ni borra (las órdenes referencian la fila por `idtar`).

A diferencia del precio por reserva (arriba), la **tarifa del modelo** sí está estructurada:

- **`wp_vikrentcar_dispcost`** (`idcar`, `days`, `idprice`, `cost`): costo total por cantidad de
  días. El **precio de 1 día** = `cost` con `days = 1`. Hay **un solo plan** de precios
  (`wp_vikrentcar_prices` id=1, "Alquiler 200km x día"), así que no hay ambigüedad. Ej.: idcar 5 =
  $70.000, idcar 20 = $110.000, idcar 15 = $10.000.
- **`wp_vikrentcar_seasons`**: ajustes por temporada. Las que usa MDZ son todas de **porcentaje**
  (`type = 1`, `val_pcent = 2`); `diffcost` = % a sumar. `from`/`to` son **segundos dentro del año**
  (`(díaDelAño − 1) × 86400`; verificado: 18-jul → `17107200`). `year` fija el año o es `NULL`
  (recurrente cada año). `idcars` = `-8-,-5-,` (modelos a los que aplica).
- **Fórmula (Andes)**: `tarifa_hoy = base(1 día) × ∏(1 + diffcost/100)` de las temporadas activas
  hoy que incluyan el modelo. Lógica pura en `src/lib/sync/rates.ts` (`computeDailyRate`), testeada.
- **Sync**: `syncCarRates` (en `src/lib/sync/engine.ts`) corre en cada `runBookingSync`, calcula la
  tarifa vigente por `idcar` y hace `updateMany` de los `vehicles` con ese `wpCarId`
  (`dailyRate` + `dailyRateUpdatedAt`). Se muestra en la ficha del auto. Solo actualiza, no crea.
- **Transportes**: el mu-plugin expone `baseDailyRate` en `/cars` y un endpoint `/seasons`
  (crudo); el motor JS hace el cálculo (única fuente de verdad). v1 solo soporta temporadas de
  porcentaje; otros modos se ignoran (quedan en base). Desde andes-sync 1.18.0 (v268) también
  vienen los descuentos (`type = 2`) con el % en negativo.
- **Escritura (v268, andes-sync 1.18.0):** con los precios en USD publicados, Andes **reemplaza
  todas** las filas de `seasons` (`PUT /seasons`, transacción InnoDB) y pasa `diffcost` a
  `decimal(12,4)`. Sus filas llevan `spname` «Andes · …», `roundmode` `PHP_ROUND_HALF_UP` e
  `idprices`/`wdays` vacíos (= todos).
- **Años bisiestos (v269):** al cobrar, VikRentCar corre un día hacia adelante toda temporada cuyo
  inicio (`1° de enero + from`) cae después del 29/02 del año del retiro, y su wp-admin la guarda con
  un día menos. Andes lee igual (`matchSeason`) y escribe días reales hasta el 29/02 y un día menos
  desde el 02/03 (`vrcSeasonWindow`). El 01/03 de un bisiesto no puede ser inicio de temporada.

### Temporadas, anticipación y dólares en la web — verificado el 21/12/2026 (v267, paso 0)

Revisado con `SELECT` contra la base real, el código de la versión MDZ de VikRentCar (`~/mdz-work-1210/new/vikrentcar`) y la API pública de la web:

- **`seasons`:**
  - `diffcost` es `decimal(12,2)`;
  - `year` ata una temporada a un año y las que cruzan el año (`from > to`) funcionan;
  - `from`/`to` son segundos dentro del año: el wp-admin resta un día después del 29/02 en años bisiestos (`createseason_new`, `admin/controller.php`), así que hay que convertirlos con esa misma lógica.
- **Cómo aplica VikRentCar las temporadas** (`applySeasonalPrices`, `site/helpers/lib.vikrentcar.php`): el % va sobre el precio promedio por día de la fila de N días de `dispcost` (o sea que conserva el descuento por alquiler largo). Las temporadas superpuestas **se suman**, y las de `type = 2` son descuentos.
  - Andes (`/seasons` de andes-sync y `computeDailyRate`) trae solo recargos y los **multiplica**. Con las temporadas de hoy, Andes cotiza abril y mayo de 2027 un 15 % más caro que la web: hay un +15 % de «Marzo, Abril» que en realidad llega al 30/06 y un −15 % de abril a mayo.
- **Temporadas cargadas hoy:** 15, todas atadas a 2026 o 2027 y para todos los modelos. Recargos de +10 y +15 %, dos descuentos de −15 % y varias superpuestas (Vendimia, Semana Santa, Malvinas e Independencia caen dentro de rangos más largos).
- **`config`:**
  - `maxdate = +12m`: se reserva hasta 12 meses adelante;
  - `mindaysadvance = 0`;
  - moneda `ARS` (`currencysymb = Arg$`).
- **Un solo plan de precios** (`prices.id = 1`). `dispcost` llega hasta 60 días (90 para el idcar 19). Hay 14 modelos en `cars`, de los que 15, 19 y 23 tienen `avail = 0`, y filas sueltas de `dispcost` para idcar 11, 12 y 13, que no existen en `cars`.
- **andes-sync 1.17.0 está instalado:** la web expone `/rates/{idcar}` y `/orders/{id}`.
- **Hoy la web convierte con tres dólares distintos:**
  - el conversor de moneda de VikRentCar (`site/helpers/currencyconverter.php`, floatrates, alrededor de $1.621);
  - el plugin `mdz-fx` (oficial de venta de dolarapi, en caché 6 h; fuente en `wordpress-plugin/mdz-fx/`), que usa un override del paso de pago que no está en la base (tema u overrides de VikRentCar);
  - el snippet 90 de Code Snippets, «MDZ — PayPal Checkout USD (dólar oficial)», que **cobra en USD** pasando el total con el oficial de venta.
  
  Decisión del dueño (v267): un solo dólar en toda la web, el de precios de Andes. Resuelto en v273: Andes lo manda por andes-sync 1.19.0 (`PUT /fx`) y `mdz-fx` 1.1.0 lo usa en el conversor (hook `vikrentcar_get_conversion_rate`), el paso de pago y el PayPal (snippet 90 nuevo).
- **El usuario MySQL de `.env` tiene `ALL PRIVILEGES`** sobre la base de WordPress, no es de solo lectura. Hay que reemplazarlo por uno con solo `SELECT`.

### Timestamps — confirmado

`ritiro`/`consegna`/`ts` son **Unix en segundos**, pero **NO son epoch UTC
absolutos**: WordPress está en `gmt_offset = -3` (Mendoza) con `timezone_string`
vacío, y VikRentCar guarda la **hora de pared local** como Unix segundos sin
convertir a UTC. Ej. `ritiro = 1791543600` "como UTC" da `2026-10-09T11:00:00Z`,
pero esas **11:00 son la hora cargada en WordPress** (no las 08:00 de Mendoza).
Por eso `ritiro`/`consegna` deben pasar por **`vikRentCarUnixToUtc()`**
(`src/lib/datetime.ts`), que reinterpreta los componentes como hora de pared de
Mendoza y devuelve el instante UTC real (11:00 → `14:00Z`). Usar
`fromUnixSeconds()` (epoch crudo) daría 3h de menos al mostrar (12:00 → 09:00).
`ts` (fecha de creación) se persiste en `rentals.booking_created_at` y se
muestra al empleado en el detalle de la reserva ("cuándo se cargó"), así que
pasa por `vikRentCarUnixToUtc()` igual que `ritiro`/`consegna` — no por
`fromUnixSeconds`, que daría 3h de menos.

### `lang` → `rentals.language` (es/en)

| `lang` en VikRentCar | conteo | → `rentals.language` |
|---|---:|---|
| `null` | 1659 | `es` (default) |
| `es-AR` | 422 | `es` |
| `es-ES` | 101 | `es` |
| `en-US` | 22 | `en` |

`resolveLocale()` (`src/lib/i18n/config.ts`) ya cubre esto: toma las 2 primeras
letras y cae a `es` por default. El empleado puede cambiarlo antes de firmar.

### `carindex` — el "sin unidad asignada" es frecuente

De 2204 órdenes: **688 con `carindex` NULL**, resto entre 1 y 3. Muchas reservas
confirmadas (típicamente de modelos con varias unidades, ej. `idcar=21` Kwid con 4
unidades) llegan **sin unidad concreta**. → Estas entran como **"reserva sin
vehículo asignado"** y aparecen en las alertas del dashboard para asignarlas a mano.
(Desde v133 el sync les asigna una unidad libre del modelo; ver `docs/features/sync-vikrentcar.md`.)
No es un caso borde: hay que diseñar el flujo asumiéndolo.

## Cliente: `customers` + `customers_orders` (con fallback obligatorio)

- **`customers_orders`**: `id`, `idcustomer` (→ `customers.id`), `idorder`
  (→ `orders.id`), `drivers_data` (text). Join directo por `idorder`.
  - ⚠️ **`drivers_data` está prácticamente sin uso** (verificado 2026-07): de 559
    filas, 1 sola no vacía y su valor es `[]`. **No** sirve para precargar
    conductores adicionales en Andes. Descartado.
- **Opcionales** ✅ (sincronizados, v6): `orders.optionals` = `"id:cantidad;"`
  (ej. `"4:1;5:1;"`); catálogo en `wp_vikrentcar_optionals` (`id, name, cost,
  perday, hmany`). Verificado: solo 3 opcionales (200km camionetas $23.000,
  200km autos $20.000, **Mejora de Seguro** $20.000/día), ~6% de cobertura.
  **Mapeo (Andes, `src/lib/sync/optionals.ts`):** la "Mejora de Seguro" (nombre con
  "seguro") es un **flag** que baja la franquicia (`bookingInsuranceUpgrade`); el
  resto son **accesorios** → `bookingAccessories` (desc) + `bookingAccessoriesAmount`
  (importe = `cost × (perday?días:1) × cantidad`). Precargan las condiciones de la
  entrega; el sync nunca pisa `pricing`. El transporte expone `/optionals` (catálogo
  crudo) y `optionals` por reserva; el cálculo vive solo en JS. **`extracosts` está
  muerto** (0 filas) → ignorado. El **permiso de cruce a Chile** está con costo 1:
  la web lo cobra como un día de alquiler (parche `MDZ-CHILE`) y Andes también (v247).
  Desde v194 el catálogo se copia en cada sync a
  `wp_optionals` (Andes), para avisar si el pack de km de la web no coincide con
  Configuración → Condiciones.
- **`customers`** (857 filas) es rico: `first_name`, `last_name`, `email`, `phone`,
  `country`, `address`, `city`, `zip`, **`doctype`**, **`docnum`** (tipo y nº de
  documento → alimenta el nro. de documento opcional de `rentals`), `company`,
  `vat`, `notes`, etc.
- ⚠️ **Hallazgo clave:** de **2062 órdenes `confirmed`, 1588 (77%) NO tienen fila
  en `customers_orders`.** El vínculo estructurado es la **minoría** (órdenes
  recientes). → El worker de sync debe:
  1. Intentar el join `customers_orders` → `customers` (preferido).
  2. Si no existe, **caer a los campos de la propia orden**: `nominative`
     (nombre), `custmail`, `phone`. `custdata` como último recurso.
  3. **Nombre desde la nota** (`src/lib/sync/client-name.ts`): si aun así la
     reserva vendría "Sin nombre", se toma la **1ª línea del `custdata`** como
     nombre — convención del staff (línea 1 = nombre, línea 2 = hora de retiro).
     Solo si esa línea **parece un nombre** (sin dígitos ni "$": las notas
     operativas viejas arrancan con la hora/precio y se descartan). El sync
     **actualiza solo** las reservas ya importadas como "Sin nombre" en la
     próxima corrida. Ej. orden 2883 → "DIEGO ALEJANDRO SOTO".

## `cars` → seed de `vehicles` (Fase 5)

- 14 modelos, **`SUM(units) = 18` unidades físicas** → la flota real ronda los 18 autos.
- Columnas útiles: `id` (→ `wp_car_id`), `name`, `units` (cantidad de unidades),
  `avail`, `img` (nombre de archivo de la foto principal), `idcat` (categorías,
  formato `"4;7;"` separado por `;`), `alias`.
- **Seed:** por cada `car` con `units = N`, crear N filas en `vehicles` con
  `wp_car_id = car.id` y `wp_car_index = 1..N`. Patente/año/color no están en el
  plugin → se completan a mano en el ABM (Fase 1). Ej. reales: "Fiat Cronos Full"
  (2 u.), "Renault Kwid Iconic 1.0" (4 u.), "Jeep Renegade" (1 u.).
- No se detectaron tablas de daños/check-in propias del plugin en uso (VikRentCar
  free); **nada que migrar** en el seed inicial. (Reconfirmar con el dueño si
  alguna vez cargaron daños manualmente.)
- **Reactivación automática (`avail`) — plugin v1.6.0:** `avail` es un toggle a
  **nivel de modelo** (`idcar`), no por unidad física — la misma ambigüedad que
  ya impedía auto-archivar (no dice qué `carindex` puntual cambió). Por eso
  **archivar sigue siendo 100% manual**. Pero la acción inversa es de bajo
  riesgo y reversible: al correr "Importar flota" (`seedFleetFromWp`), si
  `car.avail === true` y ya existe una unidad archivada para ese `wp_car_id`, se
  **reactiva** (`archivedAt = null`). Si el plugin instalado es viejo y no manda
  `avail` (`null`), no se toca nada. Vía REST el campo es **estructural** (no
  gateado por ningún toggle de privacidad — es dato operativo, no de cliente).

## Reglas de sincronización (Fase 5)

- Importar `status = 'confirmed'` **y `standby`** (sin confirmar). `standby` entra
  con `rentals.booking_confirmed = false` y se muestra en **naranja** (calendario,
  listado, detalle, dashboard); el sync la pasa a `true` si el dueño la confirma.
  Por defecto se traen (`SYNC_INCLUDE_STANDBY` default true; poner `"false"` para
  excluirlas). `cancelled` → cancelar el `rental` local **solo si aún no tiene
  entrega**. (Nota: hoy las 17 standby históricas tienen retiro pasado, así que no
  aparecen en la ventana; la función se enciende con nuevas standby a futuro.)
- **Sync incremental — decisión (Fase 5): ventana móvil.** `orders` no tiene
  columna de modificación (solo `ts` de creación). Se optó por re-escanear en
  cada corrida las órdenes cuyo `ritiro`/`consegna` caiga en
  \[hoy − `SYNC_WINDOW_DAYS_BACK` (2), hoy + `SYNC_WINDOW_DAYS_FORWARD` (default 120;
  en producción 365 desde el 24/12/2026, porque con 120 no entraban reservas de temporada)],
  comparando contra el estado local (upsert idempotente). Más simple y robusto
  que `orderhistory` para el volumen actual (~2k órdenes; ~25 en ventana típica).
  El upsert **nunca pisa** reservas que ya tienen inspección o dejaron de estar
  en `reserved` (la orden de VikRentCar deja de ser la verdad una vez que Andes
  registró el estado físico). Verificado idempotente contra datos reales.
- **Reserva editada a mano:** si el empleado edita el detalle del alquiler
  (nombre/email/teléfono/documento **y el vehículo asignado**), se marca
  `clientEditedAt` y el sync **deja de pisar** esos campos (aunque la reserva siga
  en `reserved`). Sin la marca, el sync los refresca desde VikRentCar en cada
  corrida. Además, el sync **nunca limpia el vehículo a null**: como muchas órdenes
  vienen sin unidad (`carindex` null → sin vehículo), pisar con null borraría una
  asignación manual, así que el vehículo solo se actualiza cuando VikRentCar trae
  una unidad concreta.
- **Extensión de la devolución:** VikRentCar (la web) es la **única fuente de
  verdad** de las fechas de una reserva importada. Si cambia la fecha de devolución
  (`consegna`), el sync trae la nueva fecha — **también para reservas activas** (ya
  entregadas, sin devolución), donde solo actualiza esa fecha y nada más. Se trae
  solo si **difiere** de la actual. La edición de fechas en Andes está
  **deshabilitada** para las reservas de VikRentCar (`origin=vikrentcar`): editarlas
  del lado de Andes dejaría la disponibilidad de VikRentCar (`busy`) inconsistente,
  así que las fechas se cambian siempre en la web. La edición manual de devolución
  (`updateReturnDetails`) sigue disponible **solo para alquileres manuales**
  (`origin=manual`), que el sync nunca toca.
- Mapeo de vehículo por par (`idcar`, `carindex`). `carindex` NULL → el sync elige una unidad libre del modelo (v133, `docs/features/sync-vikrentcar.md`); si no hay ninguna, alerta "Reserva sin disponibilidad" en el Home.
- `lang` → `rentals.language` según la tabla de arriba.
- Registrar cada corrida en `sync_logs` (importadas / actualizadas / errores).
- Andes es la fuente de verdad del estado físico; las funciones de daños/PDF del
  plugin no se usan.

## Reconfirmado / cerrado en Fase 0

- [x] Prefijo real: `wp_vikrentcar_`.
- [x] Versión: MariaDB 11.8.8; VikRentCar free (sin tablas de daños/check-in en uso).
- [x] Columnas de `orders` (nombres, tipos) y que `ritiro`/`consegna`/`ts` son Unix segundos.
- [x] Valores reales de `status`: confirmed / cancelled / standby.
- [x] Estructura de `customers` / `customers_orders` y columna de join (`idorder`).
- [x] `cars` para el seed y total de unidades (18).
- [x] No hay daños cargados en el plugin para migrar (a reconfirmar con el dueño).
- [x] Sin columna de "modificado" en `orders` → estrategia de sync definida arriba.
- [x] **Plan B REST implementado** (Fase 5): mu-plugin + adaptador REST. Falta que
      el dueño lo instale y cierre el `%`. Ver `wordpress-plugin/README.md`.

## Cómo reinspeccionar

```bash
# Credenciales en .env (gitignored). Script de descubrimiento en scratchpad.
node --env-file=.env wp-discovery.mjs
```
