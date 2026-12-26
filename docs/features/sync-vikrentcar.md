# Sync con VikRentCar

> Tarifas y temporadas, plugin andes-sync, standby, opcionales, cupones, cambios post-entrega, métodos de pago.
>
> Historial movido desde `CLAUDE.md` el 2026-11-25, sin cambios de contenido. Orden cronológico: si algo más nuevo contradice lo anterior, manda lo nuevo. Hay números de versión repetidos (dos secciones distintas con el mismo vN).

## v5 — Tarifa por día del auto (desde VikRentCar, actualizada por sync)

Traer y mostrar en la **ficha del auto** el **precio por día de referencia (1 día)**, que varía por temporada y se refresca en cada sincronización. Construida y **verificada end-to-end contra la base real** (acceso MySQL de solo lectura); build/lint + 65 tests en verde. **Desplegada** (migración `add_vehicle_daily_rate` aplicada; mu-plugin v1.1.0+ confirmado en vivo — `/cars` devuelve `baseDailyRate` y `/seasons` responde).

- **Modelo de datos VikRentCar** (verificado en vivo, ver `docs/wordpress-mapping.md`): tarifa base en `wp_vikrentcar_dispcost` (`days=1`, un solo plan de precios); temporadas en `wp_vikrentcar_seasons` (todas de porcentaje: `type=1`, `val_pcent=2`; `from`/`to` = segundos dentro del año; `idcars` = `-8-,-5-,`). **Tarifa hoy = base × ∏(1+%/100)** de las temporadas activas que incluyan el modelo.
- **Cálculo puro** `src/lib/sync/rates.ts` (`computeDailyRate`, `parseIdCars`, `secondsIntoYear` en hora Mendoza) — testeado (`rates.test.ts`, 9 tests).
- **Sync** `syncCarRates` (`src/lib/sync/engine.ts`) corre al final de cada `runBookingSync` (best-effort), calcula por `idcar` y hace `updateMany` de los `vehicles` con ese `wpCarId` (`vehicles.daily_rate` + `daily_rate_updated_at`; migración `add_vehicle_daily_rate`). Solo actualiza, no crea.
- **Transportes** (`src/lib/sync/{types,mysql-source,rest-source}.ts`): `RawCar.baseDailyRate` + `fetchSeasons()`. La lógica de temporada vive **solo en JS**; los transportes devuelven crudo. **mu-plugin `andes-sync.php` v1.1.0**: `/cars` agrega `baseDailyRate` (subquery a `dispcost`) y nuevo endpoint `/seasons` (SELECT-only). Los adaptadores REST toleran mu-plugins viejos (rate → null, "—" en la ficha).
- **UI:** fila "Tarifa 1 día (ref.)" en la ficha del auto (`src/app/(app)/vehicles/[id]/page.tsx`) con la fecha de última actualización. `null` → "—".
- **Verificado:** corrida real → 17 unidades actualizadas con la base correcta (hoy sin temporada activa: Cronos $80.000, idcar 5 $70.000, etc.).
- **Decisión:** solo 1 día como referencia (acordado con el dueño); v1 soporta temporadas de porcentaje (las únicas en uso).

## v6 — Plugin andes-sync configurable + más datos + reservas sin confirmar

Tanda sobre el plugin de WordPress y el sync. Construida y probada en local (build/lint + 67 tests en verde; SQL verificado contra la base real). **Desplegada** (migraciones `add_booking_paid_and_country` + `add_booking_confirmed` + `add_optionals_and_deductible` aplicadas; plugin v1.6.0 confirmado en vivo — `/bookings` devuelve `clientCountry`/`paid`, `/optionals` responde, `/cars` devuelve `avail`).

- **Plugin como plugin normal + toggles de datos compartidos** ✅ (`wordpress-plugin/andes-sync.php` v1.3.0): pantalla **Ajustes → Andes Sync** con checkboxes agrupados para elegir qué comparte por REST (Cliente/PII, Económico, Texto libre, Extras de la reserva, Tarifa/Temporadas); los **estructurales** (`wpBookingId, status, idcar, carindex, startUnix, endUnix`) van siempre. Un grupo apagado se envía `null` (o vacío para tarifa/temporadas). Link **"Configuración"** en la fila del plugin (`plugin_action_links`). Lado Andes: `rest-source.ts` coacciona `clientName` null → "Sin nombre" (columna NOT NULL) para que apagar Cliente no rompa el sync.
- **Dos campos nuevos del sync** ✅: `totpaid` → `rentals.booking_paid` (precarga la **"Seña"** en la entrega; el saldo se autocalcula; aprovecha Andes Pay Stripe; baja cobertura hoy) y `country` → `rentals.client_country` (país del cliente en el acta, i18n es/en). Migración `add_booking_paid_and_country`. **Descubrimiento (solo lectura)** descartó `drivers_data` (vacío: 1/559, valor `[]`) y `adminnotes` (0/25 en ventana); encontró **opcionales estructurados** (`orders.optionals/extracosts` + tabla `wp_vikrentcar_optionals`) como candidato futuro para "Accesorios". Ver `docs/wordpress-mapping.md`.
- **Reservas sin confirmar (standby) en naranja** ✅: el sync ahora trae `standby` por defecto (`SYNC_INCLUDE_STANDBY` default **true**; `"false"` para excluir) y guarda `rentals.booking_confirmed` (Boolean, default true; migración `add_booking_confirmed`) = `status === "confirmed"`. Los alquileres manuales nacen confirmados. Se muestran con **diferencial naranja**: barras **naranjas** en el calendario (vs azul confirmada / gris finalizada, con leyenda) + línea "Sin confirmar" en el tooltip; badge **"Sin confirmar"** (tono `orange` nuevo en `Badge`) en el listado, el detalle (con aviso "verificá antes de entregar") y el dashboard "Hoy". La alerta "reservas sin vehículo" se filtra a **confirmadas** (una standby es prematura para asignar unidad). El sync pasa `booking_confirmed` a true si el dueño confirma en VikRentCar. **Hallazgo:** las 17 standby históricas tienen retiro pasado (0 futuras) → hoy no se ve naranja; se enciende con nuevas standby a futuro.
- **Opcionales de VikRentCar → accesorios + franquicia** ✅ (plugin v1.4.0; migración `add_optionals_and_deductible`): el sync trae `orders.optionals` (`"id:cant;"`) + el catálogo `wp_vikrentcar_optionals` (endpoint `/optionals`). Cómputo puro en `src/lib/sync/optionals.ts` (parse + clasificación + importe; 9 tests): la **"Mejora de Seguro"** (por nombre) es un **flag** (`bookingInsuranceUpgrade`) que baja la **franquicia**; el resto son **accesorios** → `bookingAccessories` + `bookingAccessoriesAmount` (`cost × perday?días × cant`). **Franquicia** ahora es concepto del contrato: `ConditionSettings.deductible` + `deductibleReduced` (editables en **Configuración → Condiciones**), `ContractPricing.deductible` + `insuranceUpgrade`. En la **entrega** se precargan accesorios (desc+importe) y, si la reserva trae mejora, la franquicia reducida + el toggle "Mejora de seguro" (naranja, destacado) que intercambia la franquicia; en el **acta** se imprime la franquicia con la nota "con mejora de seguro" (i18n es/en). El sync nunca pisa `pricing`. **Verificado end-to-end** contra la base real (catálogo + `optionals` por reserva; `extracosts` está muerto → ignorado). `drivers_data` seguía descartado.
- **Reactivación automática de vehículos archivados** ✅ (plugin v1.6.0): `/cars` agrega `avail` (campo estructural, toggle de disponibilidad **por modelo**, no por unidad física). Al correr **"Importar flota"** (`seedFleetFromWp`), si `avail=true` y la unidad ya existe archivada, se **reactiva sola** (`archivedAt = null`). **Archivar sigue siendo 100% manual** (la ambigüedad por-modelo-no-por-unidad que ya hacía insegura la auto-archivación no aplica igual a la reactivación: es reversible y de bajo riesgo). Plugins viejos sin `avail` → no tocan nada. El botón muestra el resultado (creadas + reactivadas) en `/sync`.

## v84 — Código de cupón de VikRentCar en el detalle de la reserva

El dueño confirmó que `wp_vikrentcar_orders.coupon` existe (código de descuento que a veces usa el cliente, ej. "ANDESHOSTING"). Se trae por el mismo patrón que `bookingPaymentMethod` (v6): mu-plugin v1.7.0 agrega `o.coupon` al `SELECT` de `/bookings` y expone `couponCode` (gateado por el grupo "Económico", junto a `paymentMethod`/`optionals`); el adaptador MySQL de pruebas espeja el mismo campo. `Rental.bookingCouponCode` (migración `add_booking_coupon_code`) es puramente informativo — no aplica ningún descuento en Andes, el empleado sigue cargando el precio pactado a mano en "Condiciones". Se muestra en el detalle de la reserva (`DateInfoSection`, fila "Cupón", solo si vino un código), se propaga en el merge de reservas duplicadas, y **el buscador de `/rentals` ahora también matchea por cupón** (`buildRentalWhereClauses`, `src/lib/rental-list-filters.ts` — mismo `OR` de texto que ya buscaba por cliente/patente, `contains`/`insensitive`, sin índice nuevo). **Desplegado y verificado en producción** con el mu-plugin instalado: el campo llegaba, pero **el formato real de `orders.coupon` no es solo el código** — es `"%descuento;montoDescuento;CODIGO"` (ej. `"10;23000;MDZLOVER"`). Fix en v1.7.1 (mu-plugin, `andes_sync_coupon_code()`) y su espejo en `mysql-source.ts` (`couponCode()`, con test de regresión): se extrae únicamente el último segmento (el código); el %/monto del descuento no se trae a Andes. tsc/lint/844 tests en verde.

## v99 — Cambios en VikRentCar con la reserva ya entregada: lugar de devolución y aviso de total

Caso real: una devolución pasa de oficina a aeropuerto en VikRentCar, la web suma el costo, y Andes no mostraba ni el lugar ni el costo. Con la reserva ya entregada, el sync no tocaba el lugar, y el saldo sale del contrato (`pricing.total`), que el sync nunca pisa. tsc/lint/949 tests en verde; **verificado con el sync real contra la base local y Playwright a 375px** (aviso, aplicar, ignorar, carrera entre dos empleados y línea del acta; datos de prueba borrados). Migración `add_rental_total_changes` **aplicada solo en local, sin desplegar todavía**.

- **Lugar de devolución**: en una reserva `active`, el sync lo trae (`booking-upsert.ts`). No pisa una corrección a mano (`placesEditedAt`), no lo borra si el plugin no lo manda, y no toca el lugar de retiro ni las finalizadas.
- **Aviso de cambio de total** (`RentalTotalChange`, estados pending/applied/dismissed): si cambia `order_total` en una reserva `active` o `finished` con contrato cargado, el sync registra la diferencia y **sigue sin tocar `pricing`**. El detalle de la reserva muestra `PendingTotalChangeBanner`, con "Sumar al contrato" / "Restar del contrato" (importe precargado y editable, porque el contrato puede no coincidir con la web) e "Ignorar". Cualquier rol lo resuelve (`total-change-actions.ts`, con guarda contra doble aplicación); aplicar desverifica la reserva.
- **Un solo aviso pendiente por reserva** (`recordTotalChange`): si el total vuelve a cambiar se actualiza el mismo, siempre contra el total original; si vuelve a ese valor, se borra.
- **Para no cobrar dos veces una extensión**: si en la misma corrida se detecta una extensión, no se crea aviso (esa diferencia es su cobro); si el alquiler ya tiene una extensión, el aviso lo advierte.
- **Historial** en la pestaña Datos (`RentalTotalChangesSection`) y línea "Ajuste del total" en el acta (i18n es/en), igual que la de extensión. El acta guardada no se regenera sola: sale actualizada al reenviarla.
- **Límites conocidos:** la diferencia solo se detecta a partir de este cambio: una orden cuyo total ya se sincronizó antes no genera aviso. El aviso se ve solo en el detalle de la reserva (sin alerta en el Home). Los cambios de extras dentro de una reserva todavía sin entregar no necesitan aviso: sin contrato, el saldo ya usa el total de VikRentCar.

## v106 — Métodos de pago de VikRentCar: solo los activos

Al renombrar un método de pago en VikRentCar, Configuración → Medios de pago mostraba el nombre viejo y el nuevo: el catálogo `WpPaymentMethod` se armaba solo con los nombres que traen las reservas, y `orders.idpayment` guarda `"id=Nombre"` como snapshot (las órdenes viejas siguen diciendo "Stripe"). tsc/lint/982 tests en verde (+7 en `payment-gateways.test.ts`); round-trip del sync verificado contra la base local con una fuente simulada (renombre + método nuevo, idempotente) y la pantalla con Playwright a 375px. Migración `add_wp_payment_method_active` **aplicada solo en local, sin desplegar todavía**. **Requiere actualizar el plugin `andes-sync` a v1.8.0 en WordPress**; sin eso no cambia nada (se siguen viendo todos).

- **Plugin v1.8.0**: endpoint `/payments` (grupo Económico): `gateways` de `wp_vikrentcar_gpayments` (`id, name, published`) + `seenNames` (cada `"id=Nombre"` distinto de `orders.idpayment`). **Columnas de `gpayments` sin verificar contra la base real**: si no hubiera `published`, toma todo lo que existe en la tabla como activo (igual resuelve los renombres). Con el grupo apagado devuelve `gateways: null` = sin dato. El adaptador MySQL espeja lo mismo.
- **`WpPaymentMethod.active`** (null = sin dato, plugin viejo) y **`wpGatewayId`**. `syncWpPaymentGateways` (`src/lib/sync/payment-gateways-sync.ts`, al final de cada `runBookingSync`, best-effort) aplica el plan puro `planGatewaySync` (`payment-gateways.ts`, testeado): marca activo/inactivo cada nombre, crea los métodos activos que todavía no aparecieron en ninguna reserva, y **si un método se renombró (mismo id, otro nombre) le copia al nombre nuevo las asociaciones del viejo**, solo si el nuevo no tiene ninguna. Las filas inactivas no se borran: las órdenes viejas todavía traen ese nombre y `resolveWpPaymentMethod` las sigue resolviendo.
- **UI**: la lista muestra los activos (y los sin dato); los inactivos quedan en un `<details>` "Ya no activos en VikRentCar (N)", editables.

## v133 — Asignación automática de unidad en el sync + alerta "Reserva sin disponibilidad"

Las reservas web de modelos con varias unidades llegan sin `carindex` y quedaban en la fila "sin unidad" del calendario hasta que alguien las asignara. Pedido del dueño: asignarlas en el sync con chequeo de disponibilidad (no al cargar el pago: una reserva impaga también ocupa el auto) y avisar en el Home cuando no hay lugar.

- **Elección** (`src/lib/sync/unit-assignment-plan.ts`, puro y testeado; queries en `unit-assignment.ts`): primera unidad libre del modelo por número de unidad, en todo el rango. Ocupan el auto las reservas `reserved`/`active`/`out_of_service`; un alquiler con la devolución vencida ocupa la unidad sin fecha de fin. No se eligen unidades archivadas ni fuera de servicio. Entran también las `standby`.
- **Prioridades:** una unidad concreta de la web siempre gana; si choca con una asignación automática, esa se mueve a otra unidad libre o queda sin vehículo (`relocateClashingAutoAssignments`). En cada corrida, una reserva con unidad automática se revisa (cambio de fechas o de modelo en la web). Nunca se toca una unidad que vino de la web o que cargó un empleado (`clientEditedAt`). El motor procesa primero las órdenes con unidad y después las que no tienen, por fecha de retiro.
- **Migración** `add_rental_unit_auto_assignment`: `Rental.bookingWpCarId` (idcar de la orden) y `Rental.vehicleAutoAssigned` (**desplegada** el 2026-12-02; la primera corrida del sync después del deploy terminó sin errores: 45 órdenes, 0 errores; el detalle de lo asignado no se revisó contra la base de producción). Editar la reserva a mano apaga el flag. Las reservas viejas sin unidad dentro de la ventana del sync se asignan solas en la primera corrida después del deploy.
- **Home:** las reservas confirmadas sin vehículo cuyo modelo tiene unidades en Andes, pero ninguna libre, se muestran en rojo como "Reserva sin disponibilidad" (con el modelo). Las demás siguen como "Reserva sin vehículo".
- **Verificado:** tsc, lint y 1174 tests en verde (+20: `unit-assignment-plan.test.ts` y casos nuevos en `upsert-booking.test.ts`). Probado contra la base local con reservas simuladas: asigna, se reubica cuando la web ocupa la unidad, avisa cuando no hay lugar y asigna cuando se libera. Alerta revisada con Playwright a 375px; datos de prueba borrados.
- **Límites:** la web (VikRentCar) no se entera de la unidad que eligió Andes, así que puede asignar esa misma unidad a otra reserva; en ese caso Andes reubica la automática. La fila "sin unidad" del calendario no distingue todavía "sin disponibilidad".

## v158 — La unidad de la web no gana si en Andes ya está ocupada

Caso real (06/12): Andes había dejado a la orden 3417 (sin `carindex` en la web) en el KWID OE, la unidad 1, y el auto se entregó. VikRentCar no se enteró de esa unidad y le dio la unidad 1 a la orden 3433 (10/12). El sync la aceptó porque la unidad de la web siempre ganaba y solo se reubicaban las automáticas `reserved`, así que quedó encima del alquiler activo. Un empleado la movió a mano al KWID GN. Diagnóstico con consultas de solo lectura a la base de producción y al endpoint `/bookings` del plugin.

- **Regla nueva** (decisión del dueño, cambia la prioridad de v133): la unidad que manda la web gana salvo que en Andes ya esté ocupada por algo que no se puede mover: alquiler en curso, service, o reserva que vino de la web con esa unidad o que eligió un empleado. En ese caso el sync elige otra unidad libre del modelo (queda como automática) o deja la reserva sin vehículo, con la alerta "Reserva sin disponibilidad". Si lo que ocupa la unidad es una reserva automática, sigue como antes: gana la web y la automática se reubica.
- **Código:** `planWebUnit` / `isUnitHeldByOthers` en `unit-assignment-plan.ts` (puro), `resolveWebUnit` en `unit-assignment.ts`; `BusySlot.movable` = `reserved` + `vehicleAutoAssigned` + sin `clientEditedAt` (mismo criterio que `relocateClashingAutoAssignments`). Se aplica al importar y en cada corrida sobre reservas `reserved` no editadas: si la unidad de la web vuelve a quedar libre, la reserva vuelve a ella.
- **Sin migración.** Verificado: tsc, lint y 1421 tests (+11). **Desplegado** el 2026-12-07; la primera corrida del sync terminó sin errores (50 órdenes, 17 actualizadas) y una consulta de solo lectura confirmó que ninguna reserva web sin editar quedó encima de un alquiler, service o reserva fija.
- **Límite que sigue:** VikRentCar sigue sin enterarse de las unidades que elige Andes; ahora Andes lo absorbe del lado propio en vez de encimar reservas.

## v177 — Comprobantes de transferencia en la web y en Andes

- **Problema** (planteado por el dueño): una orden por transferencia queda `standby`. VikRentCar solo la bloquea `minuteslock` minutos y una pendiente no ocupa el auto, así que alguien que entra directo a la web podía reservar el mismo auto y pagar también: dos pagos para el mismo auto y día. Por Andes no pasaba, porque el sync trae las `standby` y las trata como ocupadas.
- **VikRentCar de MDZ** (módulo `mdz/receipts.php`, enganches marcados `MDZ-RECEIPTS`; copia con git en `~/Documents/vikrentcar-actual`):
  - En la página de la orden, los medios `bank_transfer.php` sin «set confirmed» (transferencia, Crypto, ACH/Wire, Banco Estado, PIX) muestran «Ya pagué» con la subida del comprobante (JPG/PNG/WEBP/PDF, hasta 10 MB, tipo detectado por el contenido, hasta 5 por orden). Textos en es/en/pt.
  - **Con el comprobante, el auto queda bloqueado hasta confirmar o cancelar** (fila propia en `tmplock`; VikRentCar ya la borra al confirmar o cancelar). Sin comprobante, la orden sigue pendiente y el auto se libera a los `minuteslock` (decisión del dueño). Si al subirlo el auto ya no está libre, se guarda igual, no se bloquea y se avisa.
  - Una pendiente con comprobante no se cancela sola al visitar la orden.
  - Email al administrador por cada comprobante. En el admin, recuadro con los comprobantes en el detalle y marca «📎 Comprobante» en el listado.
  - Archivos en `uploads/mdz-receipts/` con nombre aleatorio y `.htaccess` que niega el acceso. Solo se ven logueado con permiso de VikRentCar, o desde andes-sync con token.
- **andes-sync 1.12.0:** `/bookings` trae `receipts` y hay `/receipts/{id}` con el archivo. Solo lectura.
- **Andes:** el sync guarda la lista en `Rental.bookingReceipts` (migración `booking_receipts`). El detalle de la reserva muestra los comprobantes; el archivo se pide a andes-sync al abrirlo (`/api/rentals/[id]/receipts/[receiptId]`, con sesión y solo si el comprobante es de esa reserva). El tooltip del calendario marca «📎 Comprobante subido».
- **Se descartó** el endpoint de andes-sync que bloqueaba el auto en la web desde que el bot manda el link (v172): con esto alcanza con que gane el primero que envía la orden (decisión del dueño). El bloqueo de 30 min del link sigue solo en Andes.
- **Verificado:** PHP sin errores de sintaxis y un arnés local (detección de tipo, qué medios piden comprobante, bloque del cliente en es/en). En Andes: tsc, lint, build y 1548 tests (+5); a 375px, el detalle con dos comprobantes (uno «no bloqueó»), 404 para un comprobante ajeno y redirección al login sin sesión. **No se probó en un WordPress real** (no hay staging y no hubo permiso para levantar uno local): falta la subida real, el bloqueo, el email y el recuadro del admin.
- **Andes desplegado** (la migración corrió en el Pre-Deploy). Sin el plugin nuevo, `receipts` llega null y no cambia nada.
- **Pendiente:** instalar `vikrentcar-mdz-20261210.zip` (trae también v178) y andes-sync 1.12.0; subir `minuteslock` a 30 (OK de Gastón); cambiar el texto de los medios de pago que hoy pide mandar el comprobante por WhatsApp.

## v178 — El margen de 2 h entre alquileres no frena al equipo en el wp-admin

- Pedido del dueño: el margen de VikRentCar entre una devolución y el siguiente retiro (`hoursmorecaravail`, hoy 2 h) sigue para las reservas de la web, pero el equipo tiene que poder cargar desde el wp-admin un retiro 1 h después, o antes si el cliente devolvió temprano. Hasta ahora lo cargaban con la hora corrida.
- VikRentCar guarda en cada ocupación `realback` = devolución + margen y compara contra eso. Módulo `mdz/turnover.php` (`MdzTurnover::adjust`), enganchado en `carBookable` y `carNotLocked` (marcados `MDZ-TURNOVER`): en el wp-admin, fuera de AJAX y cron, y con permiso de VikRentCar, compara contra la devolución real. Cubre el alta desde el calendario, confirmar una orden y cambiar fechas.
- No cambia lo guardado: la reserva cargada en el admin sigue con su margen, así que la web lo respeta después de ella. La web, `admin-ajax.php` (lo usan pedidos de la web) y los invitados siguen con el margen. Andes no tiene margen propio.
- **Verificado:** PHP sin errores de sintaxis y arnés local (equipo en el admin sin margen; web, AJAX, invitado y logueado sin permiso con margen). **No se probó en un WordPress real.** Va en el mismo zip que v177.
- **Instalado por el dueño (2026-12-10), con dos correcciones suyas** ya sumadas a la copia: en producción `gpayments.file` vale `bank_transfer` (sin `.php`), así que `requiresReceipt` acepta las dos formas; y la página de la orden usa una **plantilla propia en `wp-content/uploads/vikrentcar/overrides/site/order/default.php`**, que manda sobre la del plugin. El enganche `MDZ-RECEIPTS` va ahí. La copia la guarda en `wp-content-uploads/` (no viaja en el zip del plugin): todo cambio a la página de la orden se hace en esa plantilla.

## v187 — Editar los datos del cliente ya no fija la unidad + historial del auto de cada reserva

Seguimiento de v158, a partir de una revisión de producción (solo lectura): 5 de las 15 reservas web futuras tenían la unidad fija solo por una edición.

- **`Rental.vehicleEditedAt`** (nuevo): marca que un empleado eligió el auto. Desde v133, `clientEditedAt` congelaba también la unidad, así que corregir el teléfono en el detalle, o que el cliente cargara su email en la pantalla de firma, dejaba fija una unidad automática. Ahora `clientEditedAt` solo protege los datos del cliente. El sync deja de tocar el auto solo con `vehicleEditedAt`, y lo "movible" de v158 pasa a ser `reserved` + `vehicleAutoAssigned` + sin `vehicleEditedAt`. Solo cambiar o sacar el auto en el detalle marca `vehicleEditedAt`, y un alquiler manual con auto nace marcado.
- **`RentalVehicleChange`** (nuevo, solo se agrega): cada cambio de auto queda con la unidad anterior, la nueva (nombres congelados como "Apodo · PATENTE"), el autor (el sync o el empleado) y el motivo. Lo registran el sync (al importar, al revisar y al reubicar; los textos salen de `syncChangeReason`/`relocationReason`, que son puros), el empleado en el detalle y la entrega cuando sale otro auto que el asignado. En el sync el registro es best-effort: si falla, la corrida no se corta. Se ve en el detalle de la reserva como «Historial del auto (N)», plegado, debajo de los datos del cliente. Se suma a la transacción de borrado.
- **Migración** `rental_vehicle_edits_and_changes`, con backfill conservador: las reservas ya editadas y las manuales con auto quedan con `vehicleEditedAt`, porque no se sabe en qué edición se cambió el auto.
- **Verificado:** tsc, lint, build y 1594 tests (+20). En la base local, con órdenes simuladas: unidad de la web ocupada por un alquiler activo → otra libre, con el motivo que nombra la unidad; datos del cliente editados → el sync igual reubica; unidad liberada → vuelve. Historial revisado a 375px con Playwright. Datos de prueba borrados.
- **Desplegado en Railway el 11/12/2026** (deploy de `9e4b40a`), con la migración aplicada en el Pre-Deploy.

## v192 — Un alquiler con la devolución vencida ocupa el auto solo las próximas 24 h

Caso real (12/12): la devolución de la orden 3417 venció a las 10:15 y el sync de las 10:16 sacó del KWID OE tres reservas, la 3450 (13/12), la 3425 (10/01) y la 3456 (03/03). Desde v133, un alquiler activo con la devolución vencida ocupaba la unidad **sin fecha de fin**, y desde v158 eso también desplaza la unidad que eligió la web.

- **Regla nueva** (decisión del dueño): para el sync, el auto vencido sigue ocupado hasta 24 h después de cada corrida (`OVERDUE_HOLD_MS` en `unit-assignment-plan.ts`). Se protegen las reservas de las próximas horas, y el margen avanza con cada corrida mientras no se registre la devolución. Con la regla nueva, en el caso real solo se habría movido la 3450.
- **Aplica a** la asignación automática, a la unidad de la web ocupada (v158), a la reubicación y a la alerta «Reserva sin disponibilidad» del Home. No cambia el aviso de devolución vencida ni el chequeo al asignar a mano. El bot de WhatsApp ya tenía otro criterio: para él, un vencido no ocupa el auto pasada su fecha.
- **Para un auto que no va a volver por mucho tiempo** (choque, robo): marcarlo fuera de servicio, y el sync deja de usarlo.
- Sin migración. Verificado: tsc, lint y 1610 tests (con el caso KWID OE como test).
- **Desplegado** el 12/12. En la corrida de las 12:46, con la devolución de la 3417 ya registrada, la 3450 y la 3425 volvieron solas al KWID OE. **Ajuste posterior:** el historial anotaba "La web le asignó otra unidad a la orden" cuando una reserva vuelve de una unidad del sync a la de la web. Ahora dice "Pasó a la unidad que eligió la web (está libre)" (`previousAutoAssigned` en `syncChangeReason`).

## v198 — Bloquear un auto desde Andes (y en la web)

- **Pedido del dueño:** gestionar desde Andes lo que hoy obliga a entrar a VikRentCar. Primer paso: bloquear un auto sin reserva (service, uso propio, préstamo…), sin cliente ni pago. **Excepción a "contra WordPress solo SELECT" autorizada por el dueño:** escribe solo andes-sync, solo bloqueos, con un token aparte. Después vienen las reservas manuales y ver precios.
- **Calendario:** se eligen los días como un presupuesto y «🔒 No es un presupuesto: bloquear el auto». Barra gris rayada en los carriles de las reservas; tocándola, cambiar fechas o motivo, liberar, ver el estado en la web y «Reintentar ahora». Sin horario = días completos (mismo criterio que los presupuestos). Cualquier empleado.
- **Modelo `VehicleBlock`** (migración `vehicle_blocks`), aparte de `Rental` para no tocar Reservas, Reportes, agenda ni Caja. Liberar no borra (`releasedAt`). Ocupa el auto en todos los controles: `findOverlappingRental` (alta y edición de reservas, entrega), link del bot, disponibilidad del bot, asignación de unidad del sync (nunca se mueve) y ocupación de Competencia (`overlappingBlockWhere`, `src/lib/vehicle-blocks/core.ts`).
- **Web** (andes-sync 1.13.0): `POST/PUT/DELETE /blocks`. Crea una orden confirmada sin cliente atada a la unidad, con marca `andes-block:<id>` en `adminnotes`. El cierre nativo de VikRentCar (`stop_sales`) no sirve: cierra todas las unidades del modelo. Rechaza (409) si la web tiene la unidad ocupada, el modelo cerrado o sin unidades libres (incluye pagos en curso). Andes manda: si la web falla, el bloqueo queda en Andes en rojo y se reintenta en cada sync; si alguien cancela la orden a mano en VikRentCar, el sync lo detecta y la vuelve a crear. El sync nunca importa esas órdenes como reservas (`andesBlockId`). Detalle en `wordpress-plugin/README.md`.
- **Caso conocido:** si la web vendió la unidad antes de que se publicara el bloqueo, la reserva web entra sin auto (la unidad la tiene el bloqueo, regla de v158) con la alerta «Reserva sin disponibilidad» del Home, y el bloqueo queda en rojo. Lo resuelve el equipo.
- **Verificado:** tsc, lint, build y 1674 tests (+24). Plugin: arnés PHP local con `$wpdb` sobre SQLite (27 casos). De punta a punta con el plugin real servido por `php -S` y Andes local a 375px como empleado (Playwright): alta, barra y tooltip, alargar, choque al encimar, bloqueo rechazado por la web (rojo con el motivo), liberar, y tres corridas del sync (no importa los bloqueos, reintenta cuando se libera la unidad, recrea uno cancelado a mano). Datos de prueba borrados. **No se probó en un WordPress real** (no hay staging).
- **Desplegado** en Railway el 12/12/2026 (migración `vehicle_blocks` aplicada). Sin probar contra el WordPress real. **Pendiente:** instalar andes-sync 1.13.0, definir `ANDES_SYNC_WRITE_TOKEN` en `wp-config.php` y el mismo valor en Railway como `WP_REST_WRITE_TOKEN`. Hasta entonces los bloqueos funcionan solo en Andes y se ven en rojo («No se pudo bloquear en la web»); se publican solos en el primer sync después de configurarlo.

## v201 — Reservas manuales de Andes ocupan su auto en la web

- **Pedido del dueño (segundo paso de "gestionar la web desde Andes"):** hasta ahora una reserva manual se cargaba dos veces (Andes y VikRentCar, para que la web no vendiera el auto) y después se fusionaba el duplicado. Ahora la reserva manual nueva crea sola en VikRentCar una orden que ocupa su unidad, por el mismo `/blocks` de v198 (marca `andes-block:<id>`, nunca se importa como reserva).
- **Modelo `RentalWebHold`** (migración `rental_web_holds`): una por reserva, con lo que tiene hoy la web (`published*`). `rentalId` con `SetNull`: borrar la reserva deja la publicación y la orden se libera. `planRentalWebHold` (`src/lib/rental-web-hold/core.ts`, puro) compara reserva y web: crear, actualizar fechas, mover (cancela la orden y crea otra si cambió el auto o la unidad), liberar (cancelada, borrada, sin auto, auto de tercero o fusionada con una orden de la web) o nada (lo terminado no se toca).
- **Cuándo se publica:** con `after()` después de crear, cancelar, borrar, cambiar fechas o auto, extender, entregar otro auto, volver de service y fusionar (`scheduleRentalWebHold`), sin hacer esperar al empleado. Cada sync además revisa todas (`syncRentalWebHolds`) y atrapa cualquier cambio hecho desde otro lado. Una orden cancelada a mano en VikRentCar se vuelve a crear.
- **Reserva:** recuadro «🌐 Auto bloqueado en la web (orden #N)», «Publicando…», o en rojo con el motivo (p. ej. la web ya vendió la unidad) y «Reintentar ahora». Las manuales anteriores a v201 muestran «Bloquear el auto en la web» (no se publican solas: muchas ya tienen su orden cargada a mano). El alta avisa que no hace falta cargarla en VikRentCar.
- **andes-sync 1.14.0 (opcional):** con `kind: "rental"` y `name` la orden lleva el nombre del cliente en vez de BLOQUEO. Con 1.13.0 funciona igual.
- **Verificado:** tsc, lint, build y 1720 tests (+26). De punta a punta con el plugin real (`php -S`, SQLite) y la app compilada a 375px (Playwright): alta (orden con el cliente y hora de Mendoza), cambio de auto y fechas por el sync, cancelar, borrar, unidad ocupada en la web (rojo) y reintento, publicar una reserva vieja, orden cancelada a mano recreada, y ninguna importada como reserva. Datos de prueba borrados. **No se probó en un WordPress real.**
- **Desplegado** en Railway el 12/12/2026 (migración `rental_web_holds` aplicada). **Pendiente:** instalar andes-sync 1.14.0 cuando se pueda; avisar al equipo que deje de cargar las reservas manuales en VikRentCar.

## v216 — Cambios de Andes en las reservas de la web llegan a VikRentCar

- **Pedido del dueño (sigue "gestionar la web desde Andes"):** una reserva que entró por la web y se cambia en Andes ya no hay que cambiarla también en VikRentCar. Decisiones del dueño: se manda **el total de Andes** (`pricing.total`, si hay contrato) junto con un cambio de fechas o de auto; el auto **solo si lo eligió un empleado** (`vehicleEditedAt`), nunca la asignación automática; al cancelar, **se pregunta cada vez** con la casilla «Cancelar también en la web» (marcada por defecto).
- **Qué se manda:** `planWebOrderEdit` (`src/lib/web-order-edit/core.ts`, puro) compara la reserva con lo que tiene la web. Para eso el sync ahora anota siempre las fechas y la unidad de la orden (`bookingStartAt`, `bookingEndAt`, `bookingCarIndex`; `bookingWpCarId` ya estaba), también en reservas entregadas. Fechas solo si las cambió Andes (`datesEditedAt`). Nada en reservas terminadas ni vencidas hace más de un día. Un total distinto sin cambio de fechas o auto no se manda solo.
- **Cuándo:** con `after()` desde `scheduleRentalWebHold` (mismos lugares que v201: fechas, auto, extender, cancelar…), y en cada sync (`syncWebOrderEdits`). Después de mandar, Andes anota en `booking*` lo que quedó en la web: el sync siguiente no ve diferencias ni abre un cambio de total (v99).
- **Modelo `RentalWebEdit`** (migración `web_order_edits`): estado del último envío y si se pidió cancelar. Recuadro en la reserva («🌐 La orden de la web tiene los mismos datos que Andes», «Mandando…», o en rojo con el motivo y «Reintentar ahora»).
- **andes-sync 1.15.0:** `PUT /orders/{id}` (fechas, modelo, unidad y total; mueve el `busy`, recalcula días y `realback`, borra la tarifa si cambia el modelo, rechaza si no quedan unidades libres; historial «MB») y `DELETE /orders/{id}` (cancela, borra `busy` y `tmplock`, historial «CB»; repetirlo no hace nada). Igual que el wp-admin de VikRentCar. No manda emails al cliente ni toca pagos. Rechaza órdenes `andes-block:`.
- **Verificado:** tsc, lint, build (en un worktree con solo este cambio: Caja tenía trabajo a medio hacer de otra sesión) y 1791 tests (+20). Plugin contra el arnés PHP con SQLite: cambio de fechas, auto y total, choque, fechas inválidas, token de lectura, orden inexistente y cancelada, cancelar dos veces. De punta a punta: Andes local manda el cambio, la orden queda igual, el sync siguiente no manda nada y la cancelación libera el auto. Datos de prueba borrados. **No se probó en un WordPress real.**
- **Desplegado** en Railway el 13/12/2026 (migración `web_order_edits` aplicada). **Pendiente:** instalar andes-sync 1.15.0. Hasta entonces el recuadro avisa que el plugin es viejo y se reintenta en cada sync. Ojo: una vez que Andes cambió una reserva de la web, lo que se cambie después a mano en VikRentCar Andes lo vuelve a pisar.

## v220 — Vehículos → Tarifas: los precios de la web, solo para mirar

- **Pedido del dueño (tercer paso de "gestionar la web desde Andes"):** ver los precios sin entrar a VikRentCar, solo para mirar. Eligió un calendario de precios (modelos × días). Contó que en VikRentCar los precios **cambian según la cantidad de días**, y Andes hasta ahora solo traía el de 1 día.
- **Datos:** andes-sync 1.16.0 suma `GET /rates` (solo lectura, grupo "Tarifa y temporadas"): la tabla `dispcost` entera (total por N días, el plan más barato). El sync la copia en `WpCarRate` (migración `wp_car_rates`) junto con las tarifas. Sin dato (plugin viejo o grupo apagado), no toca lo guardado.
- **Pantalla** `/rates`, pestaña «Tarifas» de Vehículos, para cualquier usuario. Muestra 30 días por página con ‹ › y «Hoy». Cada celda es el precio de 1 día de ese modelo ese día. Las columnas con temporada van en ámbar con el %, y las celdas en ámbar solo para los modelos a los que les aplica. Tocando una celda se ven los totales por cantidad de días desde esa fecha y los descuentos por medio de pago de la web. Debajo, la lista de temporadas con sus modelos.
- **Cálculo** (`src/lib/web-rates.ts`, puro): precio por día de la tabla de N días × la temporada de cada día. Las temporadas que se superponen se multiplican, como en el resto de Andes. Sin la tabla de la web, la pantalla usa lo que calcula Andes y lo avisa arriba.
- **Hallazgo para decidir:** el bot, el presupuestador y el alta de reservas cotizan 1 día × días − «alquiler largo» de Configuración, no la tabla de la web. En el detalle, cuando Andes cotiza distinto que la web, se ve en amarillo («Andes: $…»). No se cambió cómo cotiza Andes.
- **Verificado:** tsc, lint, build y 1807 tests (+6 en `web-rates.test.ts`). Plugin contra el arnés PHP con SQLite (`/rates`, `/cars`, `/seasons`). Sync de tarifas de punta a punta contra el arnés, y la pantalla con Playwright a 375px y en escritorio: temporadas, precios de 7 días más baratos y la diferencia con Andes. **No se probó en un WordPress real.**
- **Desplegado** en Railway el 14/12/2026 (migración `wp_car_rates` aplicada). **Pendiente:** instalar andes-sync 1.16.0 (incluye 1.14.0 y 1.15.0).

## v221 — La tabla de precios por días de la web sale de la regla de alquiler largo

- **Pedido del dueño (opción A, evaluada con él):** en VikRentCar se carga solo el precio de 1 día de cada auto, y el resto de la tabla (`dispcost`) sale de una regla única que usan la web y Andes. **Decisiones del dueño:** 10 % desde 7 días (7 ya tiene descuento), 15 % desde 15 y 20 % desde 30. La regla vive en Andes (Configuración → General → «Descuento por alquiler largo»).
- **Regla "desde N días":** `LongRentalTier` pasa de `overDays` ("más de N") a `fromDays` (N o más). Lo guardado antes se lee como `fromDays = N + 1`, sin cambio de comportamiento. La migración `web_rate_rule` carga la regla del dueño y la deja en el historial de Configuración. Textos del bot, plantillas y presupuestos: "10 % desde 7 días".
- **andes-sync 1.17.0:** `PUT /rates/{idcar}` (token de escritura) cambia `cost` solo en las filas que ya existen. No crea ni borra filas, porque las órdenes guardan `idtar` = id de la fila, y la cantidad máxima de días la sigue decidiendo la web. Devuelve los días que la web no tiene.
- **Llave en Vehículos → Tarifas** (solo admin; `ConditionSettings.webRatesFromRule`, apagada por defecto). Muestra una vista previa por modelo (cuántos precios cambian y cómo quedan 7, 15 y 30 días) y «Aplicar la regla en la web», con confirmación. Prendida, cada sync (`applyWebRateRule`) recalcula desde el precio de 1 día y manda lo que no coincide: si alguien cambia el precio de 1 día, el resto se ajusta solo, y lo que se edite a mano en 2 días o más vuelve a la regla. «Apagar» deja la tabla como está.
- **Respaldo (`WebRateChange`):** al prender la regla se guarda una foto de toda la tabla (`kind = snapshot`), y cada cambio queda con su precio anterior (`rule`). «Restaurar la tabla de antes» apaga la regla y vuelve a la foto, salvo el precio de 1 día, que se deja como está.
- **No cambia:** el −5 % por transferencia de la web va sobre el total que ya trae el 10 %; Andes lo sumaba (v156) hasta v222, que lo calcula igual que la web. El precio de las reservas ya hechas tampoco cambia.
- **Verificado:** tsc, lint, build y 1811 tests (+4). Plugin contra el arnés PHP con SQLite: escribe solo filas existentes; rechaza token de lectura, modelo inexistente, precios inválidos y lista vacía. De punta a punta con la app a 375px (Playwright):
  - vista previa y aplicar desde la pantalla (Kwid: 7 días 346.500, 15 días 701.250, 30 días 1.320.000);
  - subir el precio de 1 día y editar a mano un precio de 10 días: el sync recalculó y volvió a la regla;
  - restaurar: la tabla quedó idéntica a la original, salvo el precio de 1 día.
  
  Datos de prueba borrados. **No se probó en un WordPress real.**
- **Desplegado** en Railway el 14/12/2026 (migración `web_rate_rule` aplicada: la regla del dueño ya rige en el bot y los presupuestos). **Pendiente:** instalar andes-sync 1.17.0, mirar la vista previa con la tabla real y prenderla. Avisar al equipo que en VikRentCar se cambia solo el precio de 1 día.


## v242 — Reserva manual en la web: la orden va debajo del nombre

- En la ficha de una reserva manual publicada en la web, el número de la orden de VikRentCar que la ocupa aparece debajo del nombre del cliente (`· orden #3485`), igual que en una reserva importada de la web.
- El cartel verde «Auto bloqueado en la web (orden #…)» ya no aparece. Siguen apareciendo los otros estados: publicando, error con «Reintentar», liberado y reservas viejas sin publicar.
- El listado de reservas y el Home todavía muestran el número solo en las reservas importadas de la web.
- Decisión del dueño: «Extender alquiler» queda para todos los roles, como ya estaba (solo exige que el alquiler esté activo).
- **Verificado:** tsc, lint y los tests de `rental-web-hold`. No se miró en el navegador.

## v246 — La orden de una reserva manual publicada, en listados y buscadores

- **Pedido del dueño:** completar v242. El número de la orden de VikRentCar que ocupa el auto de una reserva manual publicada en la web (`RentalWebHold.wpOrderId`) ahora se ve igual que el de una reserva de la web en:
  - el listado de Reservas y las listas del Home (`ROW_INCLUDE`);
  - «Reservas vencidas sin entregar» del Home;
  - la tarjeta de la reserva en el chat de WhatsApp;
  - «Alquileres terminados con saldo».
- **Buscadores:** el de Reservas busca un número en las dos columnas (`rental-list-filters.ts`, con tope de Int para no romper la consulta con un número largo). El del Home, el de Caja, el del chat y el de Tareas usan `getRentalPickerOptions`, que ahora trae el número de las dos.
- Una sola regla: `webOrderNumber` / `WEB_ORDER_SELECT` (`src/lib/vikrentcar.ts`). Si la orden se liberó, no muestra número.
- **No cambia:** la API de agentes (`booking_id` sigue siendo solo la orden de la web) ni los movimientos de Caja.
- **Verificado:** tsc, lint y 1925 tests (+3). No se miró en el navegador.

## v267 — Precios en USD: carga y vista previa en Andes (paso 1, sin escribir en la web)

- **Pedido del dueño:** cargar en Andes el precio de 1 día de cada modelo en dólares (alta base, alta especial, baja base, baja especial) y las fechas de cada año, para después publicarlos en VikRentCar. **Decisiones:** temporada alta en ene, feb, mar, jul, oct, nov y dic, y baja en abr, may, jun, ago y sep; «especial» = fin de semana largo (feriado o fecha festiva no laborable), marcado día por día y año por año; lo no marcado es baja base. El dólar de precios es el **blue de venta**, automático y editable a mano, y es otro que el de Caja. Los pesos se redondean a $1.000 y los dólares van enteros. **Cualquier usuario** puede editar. La web sigue en pesos (diseñado para poder pasarla a USD) y el bot no cambia.
- **Pantalla** `/rates/prices`, pestaña «Precios en USD» dentro de Vehículos → Tarifas:
  - el dólar de precios;
  - los 4 precios por modelo, con el equivalente en pesos y lo que cobra hoy la web;
  - el calendario del año: meses de alta y fines de semana largos, más un calendario chico con los 4 colores;
  - la vista previa de 30 días (precio nuevo contra el de hoy) y el historial.
  
  Arriba avisa si falta el calendario de un año que la web ya vende (la web deja reservar 12 meses), si un año siguiente no tiene fines de semana largos o si a un modelo le faltan precios.
- **Datos** (migración `usd_pricing`): `PricingModelPrice`, `PricingYear`, `PricingSpecialDay`, `PricingFxSettings` (singleton), `PricingFxRate` (historial) y `PricingEdit` (historial con nombre congelado). La migración deja un **borrador**: 2026 y 2027 con los meses del dueño, y como fines de semana largos las fechas festivas que la web tenía como temporada (Navidad, Fin de año, Año Nuevo, Carnaval, Vendimia, Semana Santa, Malvinas e Independencia).
- **Dólar:** el cron del sync consulta una vez por hora dolarapi.com (`/v1/dolares/blue`, venta) y, si falla, bluelytics. Solo guarda una fila cuando el valor cambia. Ambas APIs se probaron con llamadas reales el 21/12/2026. «Fijar a mano» manda hasta «Volver a automático».
- **Lógica pura** en `src/lib/usd-pricing/core.ts` (categoría del día, pesos, avisos) y `fx.ts` (lectores de las APIs y cuál vale).
- **Verificado:** tsc, lint, build y 2036 tests (+22). Probado de punta a punta con Playwright a 375px y en escritorio como empleado, contra la base local: blue traído de la API real, precios guardados, fin de semana largo agregado y vista previa con su categoría. Sin desborde horizontal ni errores en la consola. Datos de prueba borrados.
- **Desplegado** en Railway el 21/12/2026 (migración `usd_pricing` aplicada, con el borrador). No se probó la pantalla en producción; el blue se empieza a traer en el primer cron después del deploy.
- **Paso 0 (verificación contra la web real, solo lectura):** ver `docs/wordpress-mapping.md`.
- **Falta (pasos siguientes):**
  - publicar en VikRentCar con andes-sync 1.18.0: precio de 1 día = baja base en pesos y temporadas de Andes en porcentaje, con `diffcost` a 4 decimales en la versión MDZ;
  - un solo dólar en toda la web (`mdz-fx`, el PayPal en USD y el conversor de VikRentCar);
  - el aviso de más de 30 días;
  - después, cobrar en dólares.

## v268 — Precios en USD: publicar en VikRentCar (paso 2)

- **Qué hace:** «Publicar en la web» (Vehículos → Tarifas → Precios en USD, cualquier usuario, con confirmación). Escribe dos cosas en VikRentCar:
  - en cada modelo con los 4 precios, el precio de 1 día = baja base en pesos y el resto de la tabla `dispcost` con la regla de alquiler largo (`ruleCost`, igual que v221);
  - **todas** las temporadas de la web, reemplazadas por las de Andes: una por tramo de días seguidos de la misma categoría (sin la baja base), en % sobre la baja base con 4 decimales (`type` 2 si es menor). Nunca cruzan el año, arrancan el 1° del mes en curso y llevan `spname` «Andes · Alta especial · Carnaval». Los modelos con el mismo % comparten fila.

  Los modelos sin los 4 precios quedan con su precio de 1 día y sin temporadas. La lógica pura está en `src/lib/usd-pricing/publish.ts`; `vrcSeasonWindow` copia `createseason_new` del wp-admin, bisiestos incluidos, y se probó contra 4 filas reales.
- **Decisiones del dueño:** Andes maneja todas las temporadas de la web; un cambio cargado después no se publica solo (la pantalla avisa «Hay cambios sin publicar»); el sync republica solo si el dólar de precios se movió **más de 2 %** contra el publicado (autor «Andes (dólar)»).
- **Corrida** (`src/lib/usd-pricing/publish-server.ts`, singleton `PricingPublish`):
  - el botón deja la publicación pendiente y la corre con `after()`, con candado de 3 min;
  - la pantalla sigue el estado por `/api/usd-pricing/publish-status`;
  - cada sync reintenta lo pendiente o fallido;
  - la primera vez se guarda una **foto** (todas las columnas de `seasons` + la tabla de precios) y «Restaurar la web de antes» la devuelve, apaga la republicación y borra la foto;
  - Andes copia lo publicado en `SeasonRate`/`WpCarRate` sin esperar al sync, y todo queda en el historial.
- **andes-sync 1.18.0:**
  - `PUT /seasons` reemplaza todas las temporadas en una transacción (las tablas son InnoDB, verificado) y la primera vez pasa `diffcost` a `decimal(12,4)`;
  - `GET /seasons?raw=1` devuelve la foto con la marca `raw: true`, aunque la tarifa no se comparta;
  - `/seasons` ahora trae los descuentos (`type` 2) en negativo; el lector MySQL directo también.

  Desde ahí Andes cotiza los −15 % de abril–mayo 2027 que antes ignoraba. Con 1.17.0, publicar falla sin escribir nada («plugin viejo»).
- **Migración** `usd_pricing_publish`: `season_rates.diff_percent` pasa a `DECIMAL(9,4)` y se crea `pricing_publish`.
- **Verificado:**
  - tsc, lint, build y 2048 tests (+12);
  - arnés PHP de `PUT /seasons` sobre SQLite con 13 casos: foto, reemplazo, fila inválida, rollback a mitad, restaurar, lista vacía;
  - de punta a punta a 375px contra una web falsa local: publicar, «cambios sin publicar», error con reintento desde el sync, republicación con +3,2 % (no con +1,8 %) y restaurar;
  - migración ensayada con rollback;
  - datos de prueba borrados.

  No se probó contra la web real: falta instalar 1.18.0.
- **Desplegado** en Railway el 21/12/2026 (migración `usd_pricing_publish` aplicada). Nada se publicó todavía.
- **Falta:**
  - publicar (andes-sync 1.18.0 instalado y verificado el 21/12/2026: `/seasons` acepta `PUT` y `raw`);
  - después, paso 3 (un solo dólar en la web y aviso de más de 30 días);
  - ~~bisiestos~~: resuelto en v269.

## v269 — Temporadas en años bisiestos: Andes las lee y las escribe como VikRentCar

- **Problema:** en un año bisiesto, VikRentCar corre un día hacia adelante, al cobrar, las temporadas que arrancan después del 29/02 (`applySeasonalPrices`); su wp-admin las guarda con un día menos. Andes no lo hacía: en 2028, desde el 01/03, cotizaba corrido un día (también las temporadas recurrentes: una de octubre caía del 30/09 al 30/10).
- **Lectura** (`matchSeason`/`seasonDateRange` en `src/lib/sync/rates.ts`, que usan el calendario, las cotizaciones, el bot y Tarifas): si el año es bisiesto y la temporada arranca después del 29/02, se corre un día, igual que en la web. Nunca se corre la cabeza (enero) de una temporada que cruza el año.
- **Escritura** (`vrcSeasonWindow`): días reales si arranca hasta el 29/02 y un día menos si arranca del 02/03 en adelante. **Un tramo no puede arrancar el 01/03 de un bisiesto** (VikRentCar lo lee desde el 29/02 o desde el 02/03; el wp-admin tiene ese error), así que `buildPublishPlan` iguala esos dos días con la categoría más cara de las dos. En 2028 con Carnaval el 28 y 29/02, el 01/03 se cobra como Carnaval.
- **Verificado:**
  - test de ida y vuelta: más de 400 tramos por año en 2027 y 2028 se leen exactamente en sus días;
  - por MCP contra la app local, después de publicar: en 2.286 combinaciones de día y modelo (dic 2026 – dic 2028), lo que cobra la web según Andes coincide con lo cargado salvo el 01/03/2028;
  - tsc, lint, build y 2054 tests (+6).

  Sin migración.


## v273 — Precios en USD: un solo dólar en toda la web y aviso de retiros lejanos (paso 3)

- **Qué hace:** Andes manda a la web el dólar que tiene que usar (andes-sync 1.19.0, `PUT /fx`, opción `andes_sync_pricing_fx`) y `mdz-fx` 1.1.0 lo usa en todos lados. Ese dólar es el de la **última publicación** de los precios en USD, para que un auto de USD 50 se vea a USD 50; sin publicar, el dólar de precios de hoy. Mientras una republicación está en curso o falló, la web sigue con el que tenía. Va en cada sync si cambió (`syncWebFx` en `publish-server.ts`, lógica pura en `web-fx.ts`) y detrás de cada publicación que termina bien.
- **Dónde se usa en la web:**
  - el paso de pago (el override que llama a `mdz_fx_from_ars`): no hizo falta tocarlo;
  - el conversor de moneda de VikRentCar (hook `vikrentcar_get_conversion_rate`), con las demás monedas cruzadas por el dólar;
  - el PayPal en USD: snippet 90 actualizado en `wordpress-plugin/code-snippets/mdz-paypal-usd.php`, que además deja de decir «oficial» al cliente;
  - sin Andes, `mdz-fx` usa el blue de venta de dolarapi (antes, el oficial).
- **Aviso** (Vehículos → Tarifas → Precios en USD, panel «Dólar de la web», cualquier usuario; agentes: `set_web_usd_notice`). Si el retiro es en más de N días (30 por defecto, de 1 a 365), muestra en la búsqueda, los extras y el paso de pago, en es/en/pt: «el precio de este alquiler está fijado en dólares; los pesos usan el dólar de hoy y el monto final en pesos depende de la cotización del día en que pagues el total». Solo sale con los precios publicados. Viene **apagado**, porque Andes todavía no cobra el saldo en dólares (paso 4).
- **Migración** `usd_pricing_web_fx`: `pricing_fx_settings.web_notice_enabled` / `web_notice_days` y `pricing_publish.web_fx_sent` / `web_fx_sent_at` / `web_fx_error`.
- **Verificado:**
  - tsc, lint, build y 2063 tests (+9);
  - arnés PHP (34 casos) de `/fx` y de `mdz-fx`: dólar de Andes y respaldo, caché, real cruzado, conversor (USD, cruzado, otras monedas), días hasta el retiro como VikRentCar y en qué pasos sale el aviso;
  - snippet: cobra con el dólar de `mdz-fx` ($85.250 = USD 50);
  - el aviso insertado en la página real de búsqueda de la web, a 375px y en escritorio: queda debajo de la barra de pasos, sin desborde;
  - de punta a punta contra una web falsa:
    - con 1.18.0, error «plugin viejo» sin romper el sync;
    - sin publicar, el dólar de hoy y sin aviso;
    - al publicar, el dólar publicado con el aviso;
    - con el dólar +1 % no manda nada; con +3 % republica y manda el nuevo;
    - el panel a 375px cambia los días y llega a la web con el token de escritura.
- **Desplegado** en Railway el 22/12/2026 (migración `usd_pricing_web_fx` aplicada). Hasta instalar 1.19.0, el panel muestra «plugin viejo» y cada sync lo reintenta sin afectar lo demás.
- **Falta:** instalar andes-sync 1.19.0 y mdz-fx 1.1.0, pegar el snippet 90 nuevo, prender el aviso y verificarlo en la web real. Después, paso 4 (cobrar el saldo en USD).

## v288 — Un auto que no volvió ya no deja sin auto a la reserva siguiente

Caso real (25/12): el único Jeep Renegade seguía con un alquiler manual con la devolución vencida a las 13:15. La corrida de las 13:15 le sacó el auto a la orden 3542, que retiraba el 26 a las 11:00 (por la regla de 24 h de v192), sin avisar a nadie. Antonella se lo volvió a poner a mano a las 00:55.

- **Decisión del dueño:** si lo único que ocupa la unidad es un alquiler vencido y no queda otra libre del modelo, el sync **no saca el auto**: la reserva se queda con su unidad (la de la web o la automática), o la recibe si no tenía. Si hay otra libre de verdad, la pasa a esa como antes (v192). Un service, un bloqueo o otra reserva siguen sacándola igual (`ignoreOverdue` en `unit-assignment-plan.ts`; `pendingReturn` en el motivo del historial).
- **Aviso de conflicto** «El auto todavía no volvió» en el Home y en el detalle de la reserva: una reserva que retira en las próximas 24 h (o ya debería haber retirado) un auto que sigue en un alquiler vencido, con el link al alquiler atrasado (`getReturnConflicts`, `src/lib/rental-return-conflicts.ts`). También en `get_alerts` de la API (`return_conflicts`).
- Sin migración. Verificado: tsc, lint y 2131 tests (el caso del Jeep es un test). Historial del caso leído en producción con consultas de solo lectura.
- **Desplegado** en Railway el 26/12/2026. Falta ver el aviso en pantalla la próxima vez que un auto se atrase con una reserva detrás.
