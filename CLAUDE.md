# CLAUDE.md — Proyecto Andes (MDZ Rent a Car)

Sistema interno de entregas y devoluciones de autos de alquiler. El brief original está en `PROYECTO-ANDES.md`: consultarlo cuando la tarea toque alcance de producto o una funcionalidad nueva (no hace falta leerlo para un fix o un ajuste puntual). Si una decisión de implementación contradice el brief, preguntar antes de avanzar.

Este archivo tiene solo lo que aplica a cualquier tarea. **El detalle de cada funcionalidad está en `docs/features/`** (ver "Mapa del historial" abajo): leer el archivo del área antes de tocarla. Para encontrar una versión citada en el código ("ver v34"), buscarla en `docs/features/README.md`.

## Qué es esta app

- Los empleados registran entregas y devoluciones de autos desde el celular: checklist, kilometraje, nafta, daños en croquis, fotos/video opcionales y **firma del cliente en pantalla**.
- Cada movimiento genera un acta PDF que se envía por email al cliente y al administrador.
- La devolución compara automáticamente contra la entrega (km recorridos, nafta, daños nuevos).
- Dashboard de flota + perfil de cada vehículo con historial y mantenimiento.
- Las reservas se importan periódicamente desde el plugin **VikRentCar** del WordPress de la empresa (MySQL en Hostinger, solo lectura).

## Stack

- Next.js (App Router) + TypeScript, estricto.
- PostgreSQL (Railway) + Prisma. Toda modificación de esquema vía migración (`prisma migrate dev`), nunca `db push` en cambios definitivos.
- Tailwind CSS. PWA (manifest + service worker).
- Cloudflare R2 para fotos, videos, firmas y PDFs (S3 SDK). Nada de archivos binarios en la base ni en el filesystem de Railway.
- Resend para emails. `@react-pdf/renderer` para las actas.
- Auth.js con credenciales y roles `admin` / `empleado`.
- Worker de sincronización con las tablas de VikRentCar usando `mysql2` en modo solo lectura.

## Convenciones

- **Código, nombres de variables, tablas y commits en inglés. La UI de empleados en español (Argentina).**
- **Idiomas del contenido para el cliente** (acta PDF, emails, pantalla de firma): español por defecto, conmutable a inglés por alquiler. Cada `rental` tiene un campo `language` (`es`/`en`, default `es`) que se preselecciona desde el campo `lang` de la orden de VikRentCar y el empleado puede cambiar antes de firmar. Todos los strings de cara al cliente van en diccionarios i18n desde el día 1 — nunca hardcodeados — para poder extender el inglés a toda la app más adelante.
- Zona horaria: `America/Argentina/Mendoza` en toda lógica de fechas. Guardar en UTC, mostrar en hora local.
- Kilometraje siempre entero en km. Nivel de nafta como entero 0–8 (octavos de tanque).
- Componentes de UI reutilizables entre entrega y devolución: son el mismo formulario con variantes, no duplicar.
- Las inspecciones firmadas son **inmutables**: no exponer edición ni borrado; correcciones solo como notas de admin.
- Contra la base de WordPress: **solo SELECT**. Jamás escribir, jamás importar el esquema de WP a Prisma. Única excepción (v198, v201, v216, v221, v268, v273): los bloqueos de autos, la ocupación de las reservas manuales, los cambios de Andes a las órdenes de la web, la tabla de precios por días (`dispcost`, desde la regla de alquiler largo), las temporadas (`seasons`, desde los precios en USD) y el dólar de la web (opción `andes_sync_pricing_fx`), que escribe el plugin andes-sync con su propio token.

## Notas sobre VikRentCar

- Tablas con prefijo de WordPress, típicamente `wp_vikrentcar_*`: `orders`, `customers`, `customers_orders`, `cars`, `categories`, `places`, `busy`. Los nombres de columnas derivan del italiano: `ritiro` = retiro/pickup, `consegna` = devolución/drop-off (ambos timestamps Unix).
- Una orden referencia el modelo (`idcar`) y la unidad (`carindex`). Nuestro vehículo físico mapea al par (`idcar`, `carindex`) vía `vehicles.wp_car_id` + `vehicles.wp_car_index`.
- Importar solo órdenes `confirmed` (estado `standby` configurable). El `id` de la orden se guarda como `rentals.wp_booking_id`.
- **Verificar el esquema real en Fase 0** contra la versión instalada antes de programar el sync, y documentarlo en `docs/wordpress-mapping.md`. No asumir nombres de columnas sin verlos.

## Prioridades de producto (en este orden)

1. **Velocidad y usabilidad en celular del flujo de entrega/devolución.** Es lo que se usa parado en un aeropuerto con mala señal. Un paso por pantalla, botones grandes, autoguardado local del borrador, subida de fotos comprimidas y en segundo plano.
2. Integridad de la evidencia: timestamps, autor, firma, actas siempre regenerables.
3. PDF y emails asíncronos: nunca bloquear la confirmación en el lugar.
4. Dashboard y reportes.

## Plan de trabajo

Las fases 0–11 del brief y las mejoras v3–v150 están cerradas (detalle en `docs/features/`). Cada cambio termina desplegado en Railway y probado. No mezclar cambios sin relación en un mismo commit grande.

## Comandos

```
npm run dev          # desarrollo local
npm run build        # build de producción
npx prisma migrate dev
npx prisma studio
npm run lint
npm test
```

## Testing

- Tests de los flujos críticos: creación de inspección de entrega, cierre de devolución con comparación, cálculo de daños nuevos, generación de acta.
- Probar el flujo de entrega en un viewport móvil (375px) antes de dar por cerrada cualquier tarea de UI.

## Reglas e invariantes

Lecciones que costaron un bug. Valen para cualquier tarea; el porqué está en el historial del área.

**Datos y dominio**
- **Nombre congelado:** toda relación a `User` que se muestre lleva una columna `*Name` (texto) escrita al crear y nunca actualizada, con `onDelete: SetNull` en la relación. Resolver el nombre con `displayName()` (`src/lib/user-display.ts`). Así un usuario borrado o renombrado sigue figurando en lo que cargó (v34).
- **Selectores de personas** (asignar, "en línea", menciones): filtrar con `OPERATOR_FILTER` (`src/lib/users.ts`), que excluye inactivos y Socios.
- **Roles jerárquicos** `empleado < admin < finanzas < observador` ("Socio" en pantalla; en código sigue siendo `observador`). Usar `hasAdminAccess`/`hasFinanceAccess` (`src/lib/user-permissions.ts`), nunca `role === "admin"`. El propietario es el flag `User.owner`, no un rol. Para gestión de usuarios, leer el rol real con `getActorPerm` (`src/lib/user-access.ts`): la sesión puede venir con "Ver como…". Al cambiar un permiso, actualizar a mano `ROLE_ACCESS` (`src/lib/role-access.ts`).
- **Monedas:** pesos y dólares nunca se suman entre sí en Caja (`CurrencyTotals`); Reportes convierte los USD con `usdRateAt`. BTC existe solo en los traspasos (`TransferCurrency`), nunca en `Currency`. El **dólar de precios** (blue, `getPricingFx` en `src/lib/usd-pricing/fx-server.ts`, v267) solo pasa los precios en USD de la web a pesos: nunca se mezcla con el de Caja (`UsdRate`).
- **Cuentas "Solo Finanzas"** (`PaymentMethod.financeOnly`): todo lugar nuevo que liste o permita elegir medios de pago tiene que filtrarlas con `financeOnlyAccountIds` (`src/lib/finance-only.ts`). Las cuentas Bitcoin (`isBitcoin`) no van en ningún selector de ingreso/egreso.
- **Prisma: nunca `notIn` solo sobre un campo nullable** (descarta también las filas con null). Usar `OR: [{ campo: null }, { campo: { notIn } }]`.
- **Un lugar nuevo que cree un ingreso de Caja** llama a `syncCommission` (`src/lib/commissions-sync.ts`) y a `syncAutoInvoice` (`src/lib/auto-invoice.ts`). Un lugar que **edite** un movimiento pasa `{ createIfMissing: false }`: recalcula o borra la comisión que ya tiene, nunca crea una (v190). Los rendimientos de fondos y de cuentas que rinden sobre el saldo (`yieldsOnBalance`, v191) son `FundMovement` (alta en `createFundYield`, `src/lib/fund-yield.ts`), nunca un ingreso.
- **Un lugar nuevo que cambie la plata de una reserva** llama a `autoUnverifyRental` (`src/lib/rental-verification-server.ts`).
- **Reserva en dólares** (v277, `pricing.currency = "usd"`): todos los importes del contrato son US$; las líneas de pago siguen en pesos y guardan su `usdValue`. Un lugar nuevo que agregue, saque o cambie una línea de pago recalcula con `withPaymentLines` (`src/lib/rental-currency.ts`), nunca con `paidTotal` a mano; uno que muestre un importe de la reserva usa la `currency` de `computeRentalPayments`; uno que sume pesos al contrato se traba con `isUsdPricing`.
- **Pagos de una reserva:** "Paga"/saldo suman el importe base (`RentalPayment.amount`, sin recargo del medio y sin garantías: `paidTotal` en `src/lib/contract.ts`); Caja registra lo cobrado real (`adjustedAmount`). Las garantías (`isGuarantee`) quedan fuera de Movimientos y Reportes.
- **Cargar un pago de una reserva de auto** fuera del wizard: `createRentalPayment` (`src/lib/rental-payment-create.ts`), que lo usan «Agregar pago» y Caja → +Ingreso con reserva (v212). Escribe la línea, el ingreso con su `cashMovementId`, la comisión, la factura automática y desverifica.
- **Pre-reservas de links del bot** (v172): todo control nuevo de "auto ocupado" suma las pre-reservas vigentes con `activeHoldWhere` (`src/lib/booking-links/web.ts`), que ya excluye las de prueba.
- **Bloqueos de autos** (v198, `VehicleBlock`): todo control nuevo de "auto ocupado" suma también los bloqueos con `overlappingBlockWhere` (`src/lib/vehicle-blocks/core.ts`). Las órdenes de VikRentCar con `andesBlockId` nunca se importan como reservas.
- **Reservas manuales en la web** (v201, `RentalWebHold`) **y reservas de la web cambiadas en Andes** (v216, `RentalWebEdit`): un lugar nuevo que cambie fechas, auto o estado de una reserva llama a `scheduleRentalWebHold` (`src/lib/rental-web-hold/server.ts`), que también manda el cambio a la orden de VikRentCar; si no, la web recién se entera en el próximo sync. Un auto que elige un empleado marca `vehicleEditedAt` (si no, no se manda) y unas fechas cambiadas, `datesEditedAt`; salvo la hora de retiro sola con el auto entregado (v293): marcarla haría que el sync deje de traer las extensiones cargadas en VikRentCar.
- **Auto de una reserva:** un lugar nuevo que se lo cambie registra el cambio con `logVehicleChange` (`src/lib/rental-vehicle-changes.ts`) y, si lo elige un empleado, marca `vehicleEditedAt` y apaga `vehicleAutoAssigned`. `clientEditedAt` solo congela los datos del cliente, no la unidad (v187).
- **Sync de VikRentCar:** nunca pisa `Rental.pricing` (contrato del empleado) ni lo que el empleado corrigió (`clientEditedAt`, `placesEditedAt`, `bookingNoteEditedAt`); solo escribe los `booking_*`. Contra WordPress, solo `SELECT`.
- **Habitaciones:** toda consulta de estadías que pase por `toBookingViews` lleva `include: BOOKING_PAYMENTS_COUNT`; "ocupada" = no `mirrored` y `countsAsOccupancy` (`src/lib/rooms/queries.ts`).
- **Fechas puras** (`@db.Date`: estadías, días especiales, turnos, vencimientos): `keyToDate`/`dateToKey` (`src/lib/rooms/dates.ts`), nunca `formatDateInput`, que corre el día.
- **Textos firmados:** el diccionario `legal` (`src/lib/i18n/dictionaries.ts`) y `ORIGINAL_OWNER_CONTRACT_TEXT` no se editan más (los firmaron inspecciones y contratos viejos). Las condiciones nuevas se cargan como versión desde Configuración → Contrato.
- **Borrar una reserva** (`src/app/(app)/rentals/actions/delete.ts`): todo modelo nuevo con FK obligatoria a `Rental` se suma a la transacción de borrado.
- **Precio de una reserva:** el contrato (`Rental.pricing`, con total) manda sobre los `booking_*` de la orden en todo lo que muestre o sume precio o extras. Editarlo después del alta va por `preparePriceEdit`/`savePriceEdit` (`src/lib/rental-price-edit-server.ts`, v229), que deja historial y desverifica. Con la reserva finalizada solo se corrige el total, por `correctRentalTotal` (admin, v295): marca `afterReturn` para que el acta siga mostrando el total firmado.
- **Precio de hoy de un auto** (v292): sale de `currentDayRate` (`src/lib/day-rate.ts`) con los datos de `getDayRates`, y al cotizador van esas mismas `seasonRows`. Nunca leer `Vehicle.dailyRate` directo: en un auto propio es una copia que queda vieja hasta el próximo sync (solo vale en uno de tercero, donde se carga a mano).
- **Descuento acordado** (v248, `pricing.discount`): `pricing.total` ya viene neto. Un lugar nuevo que arme el total de una reserva desde sus partes resta `discount.amount`; uno que reescriba `pricing` entero (como la entrega) lo conserva.
- **Líneas de pago vinculadas a Caja** (`RentalPayment.cashMovementId`): la versión guardada en la reserva manda sobre la de cualquier borrador o formulario (`mergeLinkedPayments` en `src/lib/contract.ts`), y solo se anulan eliminando el movimiento en Caja (v144).
- **Saldo de una cuenta propia** = movimientos + traspasos + ajuste manual + **ajustes de arqueo vigentes + rendimientos de fondos** (los dos vienen de `getAdjustmentEvents`, `src/lib/cash-count-adjustments.ts`). Un cálculo nuevo de saldo o de su evolución los suma; Reportes los incluye en el Neto, no en Ingresos/Egresos (v157, v159). El saldo deja afuera el ingreso de lo retenido de una garantía (`BALANCE_MOVEMENT_WHERE`, `src/lib/guarantee-balance.ts`): ya está en toma − devolución (v199). Un cheque diferido (v205) mueve el saldo en su `debitDate`, no en `createdAt`: un cálculo nuevo de saldo filtra con `debitedWhere(now)` y fecha cada movimiento con `balanceDate` (`src/lib/deferred-check.ts`); Reportes y Movimientos siguen con `createdAt` (emisión).
- **Garantías** (`CashMovement.isGuarantee`) vinculadas a una reserva o estadía nunca cuentan como cobrado: toda suma de lo pagado filtra `isGuarantee: false`.
- **Tareas abiertas** (v227): pendiente, en proceso y bloqueada cuentan igual. Toda consulta o control nuevo de "tarea sin hacer" usa `OPEN_TASK_WHERE` / `isOpenTaskStatus` (`src/lib/task-status.ts`), nunca `status: "pending"`. Terminar va siempre por `completeTaskTx` (guarda el estado previo y deja la línea en el hilo).
- **Singletons** `id=1`: `ConditionSettings`, `EmailSettings`, `WhatsAppSettings`, `WhatsAppBotConfig`, `PricingFxSettings`, `PricingPublish`.
- **Reportes** está cacheado (`unstable_cache`, tag `reports`): un cambio que lo afecte llama a `revalidateTag("reports")`. El dashboard del Home no se cachea a propósito.
- **Etiquetas de WhatsApp** (v175): el estado del chat lo mueven solo `applyAutoStatus` (reglas, siempre hacia adelante y sin pisar lo puesto a mano, salvo Confirmado por la reserva) y `setChatStatus` (a mano; con `null` recalcula desde los hechos, v179), en `src/lib/whatsapp/conversations.ts`. Tema y fuente son listas cerradas (`categories.ts`): la IA nunca crea etiquetas. Un lugar nuevo que mande un precio al cliente llama a `markQuotedIfPrice` (`send.ts`).
- **Métricas de WhatsApp:** solo salen de `getWhatsAppMetrics` (`src/lib/whatsapp/metrics-queries.ts`), con las definiciones de `METRIC_DEFINITIONS`. Una pantalla nueva no las vuelve a calcular por su cuenta (v153).
- **Precios y condiciones en textos para el cliente** (plantillas rápidas, políticas y ejemplos del bot): salen de `src/lib/whatsapp/template-values.ts` (variables `{{…}}`); no se escriben montos fijos ni se recalcula la tarifa por otro lado (v154). Al prompt del bot nunca le llega un `{{…}}` sin valor (`fillForModel`, v194).
- **API para agentes** (v165): un dato nuevo que se exponga a agentes va como herramienta en `src/lib/api/tools/<área>.ts` y se suma a `READ_TOOLS` (`src/lib/api/read-tools.ts`), que sirve a la vez al MCP y al REST; reusa la consulta de la pantalla y filtra las cuentas "Solo Finanzas" según `actor.canSeeFinanceOnly`. Una herramienta que escriba necesita un alcance nuevo en `API_SCOPES` (`src/lib/api/token-format.ts`), no se suma a `read`, va en `WRITE_TOOLS` y reusa el alta de la pantalla (v167: `createMovement`, `src/lib/cash-movement-create.ts`).
- **Llamadas a Claude** (v233, v260): todo lugar nuevo que llame a la API registra el consumo con `recordMessageUsage`/`recordLlmUsage` (`src/lib/llm-usage/record.ts`) bajo una clave de `LLM_FEATURES`; un modelo nuevo suma su precio a `MODEL_PRICES` (`src/lib/llm-usage/pricing.ts`). El cliente y el "¿hay clave?" salen de `anthropicClient`/`hasLlmKey` (`src/lib/llm-key.ts`, la clave puede venir de Configuración), nunca de `process.env.ANTHROPIC_API_KEY`.
- **Km de una inspección** (v259): un km mal cargado se corrige con `InspectionKmCorrection`, nunca editando la inspección. Todo cálculo nuevo de km (recorridos, gráficos, comparaciones) trae `kmCorrections: KM_CORRECTION_SELECT` y usa `effectiveKm` (`src/lib/inspection-km.ts`).
- **De cara al cliente** (acta, emails, bot, pantalla de firma): nunca el apodo interno del auto. Usar `vehicleBrandModel` (`src/lib/vehicle-ui.ts`).

**Next.js / React (Next 16, React 19)**
- Un archivo `"use server"` exporta solo funciones async y tipos, nunca constantes. `next build` no siempre lo detecta, explota en runtime.
- Lo que exporta un archivo `"use client"` no se puede llamar como función desde un Server Component: los helpers puros van en un módulo sin directiva.
- `import "server-only"` bloquea el módulo entero para el cliente: una función pura que use el cliente va en un archivo aparte.
- **Nada que se pollee en segundo plano es un Server Action** (su ID cambia en cada deploy): usar una ruta `/api/...`.
- **Trabajo largo disparado por un botón** (scraping, corridas): nunca dentro de la Server Action; abrirlo con candado en la base, ejecutarlo con `after()` y mostrar el avance por una ruta `/api` (ver v130). Una "corrida en curso" siempre con vencimiento.
- Las Server Actions devuelven `{ error }` en vez de tirar: Next redacta el mensaje de un `throw` en producción.
- `<form action>` resetea los campos no controlados al terminar: formularios cuyo valor tiene que sobrevivir, controlados; filas editables inline con `key` compuesta por los campos editables.
- Nada de `setState` dentro de `useEffect` (lint `react-hooks/set-state-in-effect`): resolverlo en el evento que lo dispara.
- Modo oscuro con `[data-theme="dark"]` / variante `dark:`, nunca `@media (prefers-color-scheme)`.
- Headers de seguridad y CSP en `next.config.ts` (`connect-src` necesita `data:`); límite de body de Server Actions en 20 MB ahí mismo.
- `pg_advisory_xact_lock` (devuelve `void`) va con `$executeRaw`: con `$queryRaw` Prisma no puede leer la columna y explota.
- Prisma está fijado en 6 a propósito (Prisma 7 exige driver adapters). Si un campo nuevo del schema explota en runtime con el dev server viejo: `npx prisma generate` y reiniciar.

**UI**
- Una pantalla nueva se suma a `COMMANDS` (`src/lib/command-palette.ts`) y, si vive dentro de un área, a `isActive` (`src/components/app-nav.tsx`). Una de Configuración va en `SETTINGS_SECTIONS` (`src/lib/settings-catalog.ts`, de ahí salen la página y la paleta) y arriba del título lleva `SettingsBackLink` (v234); su estado y sus avisos de «falta configurar» van en `buildSettingsOverview` (`src/lib/settings-overview.ts`, v235).
- **Explicar con `?`, no con texto fijo** (v284, pedido del dueño): un párrafo que explica qué es algo va en `HelpTip` (`src/components/ui/help-tip.tsx`) o en el `help` de `SectionHeading`/`SubsectionTitle`; debajo de un título o campo, como mucho una frase. Avisos y alertas siguen visibles.
- **Feedback** (v287): nunca `window.confirm` (en el celular se acepta sin querer): confirmar en el lugar (`ConfirmDeleteCard` o una franja). Una confirmación de éxito lleva `CheckIcon draw`; un campo obligatorio que falta se señala con `flagAttention` (`src/lib/client/attention.ts`). Animaciones nuevas con `motion-safe:` o dentro del bloque de «reducir movimiento» de `globals.css`. Una lista nueva con borrado envuelve cada fila en `RowTransition` y el borrado llama a `markRowRemoval` (`ConfirmDeleteCard` ya lo hace, v289); quitar evidencia en el wizard va con `HoldToDelete`.
- Reusar `src/components/ui` (`fields.tsx`, `Modal`, `TabBar`, `Badge`…). Modales siempre con `<Modal>`. Fechas tipeables en el celular con `DateField`, no `<input type="date">`.
- **Pantallas con `AutoRefresh`:** después de un deploy, el refresco recarga la página entera y borra lo que no esté guardado. Un cuadro donde se escribe algo largo marca `data-hold-refresh` (`HOLD_REFRESH_ATTR`) mientras tiene texto y guarda el borrador con `src/lib/client/local-draft.ts`; la página le pasa `buildId={getBuildId()}` al `AutoRefresh` (v218, v219).

**Deploy e integraciones**
- Railway corre las migraciones en el Pre-Deploy (`npx prisma migrate deploy`). Variables mínimas: `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL` (sin ella el login redirige a localhost), `NEXT_PUBLIC_APP_URL`. Cron de `POST /api/sync` cada 15 min (servicio `sync-cron`). Desde local no hay acceso a la base de producción.
- Integraciones externas (Chakra, iCal de Booking/Airbnb, `gpayments` de VikRentCar…): lo que no se probó contra una llamada real se marca "sin verificar". Para confirmar el formato real, poner un log temporal y mirar los logs de Railway (así se resolvió el webhook de Chakra, v20).
- Plugins de WordPress: el zip se arma comprimiendo la carpeta del plugin, no los archivos sueltos de adentro (si no, quedan dos copias activas y da un fatal error).

## Mapa del historial (`docs/features/`)

Leer el archivo del área antes de tocarla. Cada uno está en orden cronológico; si algo nuevo contradice lo anterior, manda lo nuevo.

- `fases-0-11.md`: fases del brief (fundaciones, auth, entrega, devolución, dashboard, sync, tests, documentos, liquidación, firma remota, reportes).
- `entrega-devolucion.md`: wizard, evidencia offline, km, liquidación, devolución tardía, firma remota en vivo, contrato versionado, acta.
- `caja.md`: ingresos/egresos, garantías, pagos en USD, condonar saldo, facturación, CSV, aprobación de cambios de empleados.
- `caja-cuentas.md`: proveedores/asociados, subcuentas, Saldos, traspasos, Caja fuerte, Billetera, comisiones, fondos, Bitcoin, Finanzas, compensaciones.
- `whatsapp.md`: inbox (Chakra), webhook, ventana de 24 h, estados de triage, bot de IA con tools, adjuntos.
- `calendario.md`: grilla de flota, barras, horarios y lugares, presupuestos, precios por forma de pago.
- `vehiculos.md`: ficha, GPS, service, competencia, autos de terceros, contrato de cesión, permisos.
- `reservas.md`: notas de equipo, estados, indicador de pago, verificación, menciones, alta manual con precio y extras.
- `sync-vikrentcar.md`: plugin andes-sync, tarifas/temporadas, opcionales, cupones, cambios post-entrega, bloqueos de autos, reservas manuales publicadas en la web, cambios de Andes a las órdenes de la web, la pantalla de Tarifas y la regla de alquiler largo en la tabla de la web (y `docs/wordpress-mapping.md` para el esquema).
- `stripe-plugin.md`: pasarela Andes Pay Stripe para VikRentCar.
- `usuarios-auth.md`: logins, contraseña, roles, propietario, inactividad, "Ver como…".
- `api-mcp.md`: tokens de API, servidor MCP (`/api/mcp`) y REST (`/api/v1`) para agentes y rutinas.
- `reportes.md`, `habitaciones.md`, `tareas-equipo.md` (tareas, horarios, agenda), `plataforma.md` (auditoría v12, nube, paleta, tema, navegación, correos).

## Cómo documentar un cambio

Así este archivo no vuelve a crecer:
1. El detalle va en el **mensaje del commit**.
2. En `docs/features/<área>.md`, una sección `## vN — título` breve (5 a 10 líneas): qué cambió, decisiones del dueño, qué se verificó, migraciones, si quedó desplegado y qué falta. Sumar la fila al índice de `docs/features/README.md`. **Próxima versión: v297.**
3. En este archivo, solo si aparece una regla nueva que valga para cualquier tarea (va en "Reglas e invariantes") o cambian los pendientes del dueño.

## Pendientes que dependen del dueño

- Casilla remitente de emails y verificación del dominio en Resend.
- Cantidad de empleados. Política de nafta (hoy solo se registra la diferencia, no se cobra).
- Probar en un celular real: flujo offline de la entrega (modo avión), firma por QR y el flujo de entrega a 375px.
- VikRentCar de MDZ (v177 comprobantes de transferencia + v178 sin margen de 2 h en el wp-admin): instalar `vikrentcar-mdz-20261210.zip` y andes-sync 1.12.0, subir `minuteslock` a 30 y cambiar el texto de los medios de pago que pide el comprobante por WhatsApp.
- Reservas manuales en la web (v201): avisar al equipo que ya no las cargue en VikRentCar.
- Regla de alquiler largo en la web (v221): andes-sync 1.17.0 ya está instalado (verificado el 21/12/2026); mirar la vista previa en Vehículos → Tarifas, prender «Aplicar la regla en la web» y avisar al equipo que en VikRentCar solo se cambia el precio de 1 día. Revisar en Bot → Políticas y ejemplos los textos que digan «más de 7 días».
- Comprobante por WhatsApp (v237): mandarlo a un teléfono propio y confirmar que llega; si el chat dice «No le llegó», pasar el motivo.
- Multas (v251, v252): tocar «Consultar ahora» en Ciudad y en Guaymallén y, si aparece un acta, revisar que la fecha, la infracción y el monto se lean bien (la lectura de un acta real está sin verificar), y probar en el portal de Provincia si «N° de documento» acepta el CUIT de la empresa.
- Racha de Tareas (v256): apagar «Con racha» a Andrés en Usuarios.
- Precios en USD (v267–v270, v273): el dueño cargó los precios y publicó en la web (22/12/2026). Paso 3 (v273): instalar andes-sync 1.19.0 (`andes-sync.php.zip`) y mdz-fx 1.1.0 (`mdz-fx.zip`), pegar en Fragmentos de código → snippet 90 el código de `wordpress-plugin/code-snippets/mdz-paypal-usd.php`, y recién ahí prender el aviso de retiros lejanos en Vehículos → Tarifas → Precios en USD. Paso 4 (cobrar el saldo en USD) a decidir.
- WordPress: el usuario MySQL de `.env` tiene todos los permisos; crear en hPanel uno de solo lectura (`SELECT`) y sacar las IPs de «MySQL remoto» que no se usen.
- Programar el cron diario de `POST /api/daily-summary` en Railway (mismo mecanismo que `/api/sync`).
- PROD-03: decidir cómo se arman las plantillas de condiciones por modelo/segmento (3 opciones en `docs/features/plataforma.md`, v12).
- Completar las plantillas de WhatsApp `/licencia` y `/butaca`, y revisar las demás (v149).
- Cargar en Configuración → Medios de pago el «% de descuento opcional»: 10 en Efectivo (v145) y 5 en BBVA SAS, Mercado Pago SAS y Santander (v296); después corregir las reservas viejas desde Caja → «Descuento en efectivo sin marcar» (v200).
- Cargar en Configuración → Medios de pago el ajuste de saldo de Stripe (v44, en `caja-cuentas.md`) y el de los 4 asociados (v70).
- Prender el cierre automático de WhatsApp en Bot → Bandeja (OK dado, 919 a cerrar) y confirmar que «Marcar leída» saca un chat de «Por responder» (v161).
- Borrar de Políticas del bot el tema «Tarifas de traslado (retiro/devolución en el aeropuerto)»: el monto ahora sale de la web (v162).
- Revisar las 12 reservas vencidas sin entregar que lista el Home y cancelarlas, fusionarlas o borrarlas (v188).
- Correr «Revisar montos fijos» en WhatsApp → Plantillas para pasar los montos escritos a mano a variables (v154).
- Bot → Políticas «Kilómetros» y los dos ejemplos del pack de km: cambiar los $20.000 por `{{pack_km:auto}}` / `{{pack_km:camioneta}}` (v194) y probar en Probar.
- WhatsApp v175: cargar en Configuración → Medios de pago, en la referencia de cada cuenta propia, CBU/CVU y alias (para comparar el destinatario de los comprobantes), y el % de seña en Bot → Etiquetas (vacío = no se compara contra la seña).
- Varias secciones del historial dicen "sin desplegar todavía" y pueden estar desactualizadas: antes de asumir algo de producción, confirmarlo (por ejemplo, `npx prisma migrate status` contra Railway).

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
