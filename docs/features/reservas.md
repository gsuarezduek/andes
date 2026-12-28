# Reservas (alquileres)

> Notas de equipo, estados/colores, indicador de pago, ajustes de flujo, verificación, menciones.
>
> Historial movido desde `CLAUDE.md` el 2026-11-25, sin cambios de contenido. Orden cronológico: si algo más nuevo contradice lo anterior, manda lo nuevo. Hay números de versión repetidos (dos secciones distintas con el mismo vN).

## v7 — Notas del equipo (vehículos y reservas) + nombres/colores de estado unificados

Mensajería interna entre compañeros sobre un auto o una reserva (distinta del campo libre `notes` de la ficha del vehículo), más la unificación de cómo se muestra el estado de un alquiler en toda la app. Construida y probada en local (build/lint/tsc/tests en verde; verificado por navegador con Playwright en viewport móvil 375px y en el Calendario). **Desplegada** (migraciones `add_vehicle_notes` + `add_rental_notes` aplicadas en Railway).

- **Notas de vehículo** (`VehicleNote`, migración `add_vehicle_notes`) y **notas de reserva** (`RentalNote`, migración `add_rental_notes`): mismo diseño en los dos modelos — `text`, `createdById`/`createdBy` (quién la cargó), `resolvedById`/`resolvedBy` + `resolvedAt` (quién y cuándo la resolvió; `resolvedAt` null = activa). Cualquier rol puede cargar/resolver (es comunicación de equipo, no una acción de admin). Acciones en `vehicles/[id]/notes-actions.ts` y `rentals/[id]/notes-actions.ts`.
- **Ficha del vehículo** (`/vehicles/[id]`) y **detalle del alquiler** (`/rentals/[id]`): sección **"Notas del equipo"** justo después del título/badge de estado. Notas activas resaltadas en rojo con autor+fecha y botón **"Resolver"**; formulario para agregar; **historial** (`<details>`) con las resueltas (autor, fecha de carga, quién la resolvió y cuándo).
- **Notificaciones (círculo rojo con conteo):**
  - **Calendario:** sobre la **patente** (notas del vehículo) y sobre la **barra de la reserva** (notas de la reserva); al pasar el mouse, tooltip con el texto de cada nota + autor + fecha. `getCalendarData` (`src/lib/calendar.ts`) agrega `CalendarRow.activeNotes` y `CalendarBar.activeNotes`; `calendar-grid.tsx` generaliza el hover existente con un `HoverContent` discriminado bar/notes (antes solo para la patente, ahora también para la barra, con `stopPropagation` para no pisar el tooltip de la barra).
  - **Listado de Alquileres** (`/rentals`): círculo rojo con el conteo de notas sin resolver junto al título de cada fila (`_count.teamNotes` filtrado por `resolvedAt: null` en la query).
  - Al resolver la nota (desde la ficha del vehículo o el detalle del alquiler), la notificación desaparece de todos lados.
- **Nombres y colores de estado unificados:** el Calendario ya distinguía "Confirmado" (ámbar) / "Pendiente" (naranja) para una reserva `reserved` según `bookingConfirmed`, mientras que el listado y el detalle de Alquileres mostraban "Reservado" + un badge aparte "Sin confirmar". Se estableció el Calendario como fuente "oficial": nuevo helper `rentalStatusDisplay(status, bookingConfirmed)` en `src/lib/rental-ui.ts` (reemplaza el viejo `rentalStatusTone`) que devuelve un único `{label, tone}` — Confirmado/Pendiente/Activo/Finalizado/Cancelado — usado ahora en el listado, el detalle y el Calendario (que ya no duplica la lógica del label). El filtro por estado del listado (`/rentals`, dropdown "Todos los estados") sigue mostrando los 4 valores crudos del enum (`rentalStatusLabels` de `labels.ts`, sin tocar) porque es ortogonal — ya existe un dropdown separado de Confirmación.
- Sin cambios en el sync ni en el campo `notes` legado de `Vehicle` (sigue siendo texto libre de la ficha, no relacionado).

## v9 — Indicador de pago (borde) en Calendario / Alquileres / Home

Marca visual para saber, sin entrar a cada reserva, si una reserva **Activa** (verde) o **Confirmada** (ámbar) ya está 100% pagada o todavía tiene saldo pendiente. Pendiente/Cancelado/Finalizado quedan afuera a propósito (decisión del dueño). Construida sobre `computeRentalPayments()` (`src/lib/rental-payments.ts`, agregada en `af7bb0a` junto al botón "Agregar pago") — no hizo falta ningún dato ni migración nueva.

- **`paymentAccent(status, bookingConfirmed, payments)`** (`src/lib/rental-payments.ts`, testeada): `"complete"` si `balance <= 0`, `"pending"` si `balance > 0`, `null` si no aplica (pendiente/cancelado/finalizado) o no hay datos suficientes (reserva confirmada sin seña cargada ni referencia de VikRentCar) — en ambos casos no se resalta nada.
- **Colores** reusando semántica ya establecida: `emerald` (ya es "cobro" en Caja) = pagado completo, `red` (ya es "alerta/vencido") = falta saldo. Dos helpers en `src/lib/rental-ui.ts`: `paymentBorderClass` (borde izquierdo de 4px, para filas/barras — no pisa el color de fondo que indica el *estado*) y `paymentRingClass` (`ring-2`, para el `Badge` de estado vía el nuevo prop `ring`).
- **Calendario**: `CalendarBar` suma `paymentAccent`/`balance` (calculados server-side en `toBar`, `src/lib/calendar.ts`); la barra se resalta con `paymentBorderClasses` (`bar-style.ts`) y el tooltip agrega una línea ("Pagado completo" / "Falta pagar $X").
- **Listado de Alquileres** (`rental-list.tsx`) y **Home** (`MovementRow` de "Hoy" + fila de "Flota → Alquilados"): mismo borde en la fila, `ring` en el Badge de estado, y texto chico en rojo ("Falta $X") cuando corresponde — no depende solo del color.
- **Detalle de la reserva**: `ring` en el Badge de estado + cartel rojo con el saldo cuando falta pagar. Nuevo aviso (mismo estilo que el de "sin confirmar" que ya existía) cuando la reserva está **confirmada pero sin ningún pago cargado**: *"Reserva confirmada sin seña registrada en Andes — cargá el pago con el botón de arriba"* — operacionaliza la regla del dueño (en VikRentCar no se confirma sin seña; la idea es que esa seña quede cargada también en Andes vía "Agregar pago").
- Sin cambios en `bookingConfirmed` ni en el sync — sigue siendo una convención operativa de VikRentCar, no una validación de Andes. Sin el indicador en `Finalizado` (fuera de alcance a propósito; extensión chica sobre `paymentAccent` si en algún momento interesa para cobranza).

## v33 — Ajustes de flujo sueltos (service/arreglo, reasignación, orden de reservas, usuarios, sesión)

Tanda de fixes y ajustes puntuales sin una iniciativa única detrás.

- **Service/arreglo ya no cancela la reserva**: reemplaza el flujo viejo de "cancelar y bloquear el auto a mano" por un estado propio del enum, `Rental.out_of_service` (migración `add_rental_out_of_service`; color propio en calendario/listado). El mismo control alterna "Marcar service/arreglo" (registra motivo/km/taller) ↔ "Volver a poner en servicio"; al cerrarlo la reserva pasa a `cancelled` recién ahí, con fecha real. `MaintenanceLog` suma `rentalId`; un auto en service ya no se pisa con otra reserva.
- **"Asignar igual" tras un choque de fechas**: si el auto elegido al crear/editar una reserva choca con otra, ahora se puede confirmar igual (atado a ese choque puntual). De paso corrigió un bug de React 19: `<form action>` resetea campos no controlados de forma asincrónica tras el submit, así que el `<select>` de auto podía reenviar en silencio el valor original en vez del elegido — se pasó a formularios controlados.
- **Mensaje visible al rechazar un auto** en el formulario de reserva: antes el `<select>` se pintaba en rojo sin explicar por qué; ahora completa el motivo real (no existe / archivado / choque de fechas) y hace scroll hasta el campo.
- **`/rentals`: orden global por fecha de retiro o de reserva** reemplaza el viejo dropdown "Ordenar por fecha/cliente/estado" (que solo afectaba resultados ya filtrados): un switch **Fecha de retiro** (default, agrupado por mes/día) / **Fecha de reserva** (`bookingCreatedAt`, lista plana por orden de ingreso del pedido), visible siempre arriba de todo, sin relación con el `vehicles.sortOrder` del Calendario (ver v30).
- **Borrar un usuario** (además de desactivarlo): requiere que ya esté desactivado, bloquea auto-borrado. Fix aparte: el error se devolvía con `throw new Error()`, que Next.js redacta en producción — se pasó a devolver `{error}` como ya hacían el resto de las acciones de usuarios. **Corregido en v34:** el caso real (usuario con inspecciones firmadas) seguía crasheando sin mensaje — ver v34 para el fix de fondo.
- **Logout automático a 1 hora** (antes 30 min): `maxAge: 60*60` / `updateAge: 10*60` en `src/auth.config.ts`, misma proporción 6:1 que antes.
- **Cron de `/api/sync` confirmado en Railway** (proyecto "andes", servicio "sync-cron", cada 15 min) — el trigger `schedule` de GitHub Actions (best-effort, con atrasos de hasta 4h vistos en `sync_logs`) se sacó, quedando `workflow_dispatch` como respaldo manual. **No afecta** el pendiente de `/api/daily-summary` — son mecanismos independientes, ese sigue sin cron propio (ver pendientes).
- **Tareas**: la lista (pendientes e historial) ahora muestra también quién creó cada tarea y cuándo, no solo a quién está asignada.

## v53 — Verificación de reservas por un admin

Un admin revisa una reserva (pagos, datos) y la marca como **verificada**; todos ven en el Calendario cuáles lo están. Construida y probada en local (tsc/lint/554 tests en verde; verificado por navegador con Playwright a 375px: admin verifica/quita, empleado solo ve, tilde en el Calendario, filtro del listado y desverificación automática por un pago nuevo). Migración `add_rental_verification` (aplicada en local, **sin desplegar todavía**).

- **Modelo**: estado actual en `Rental` (`verifiedAt`/`verifiedById`/`verifiedByName`, nombre congelado como en v34) + historial append-only `RentalVerification` (`verified`/`unverified`/`auto_unverified`, quién, cuándo, motivo). Sin nota al verificar (decisión del dueño).
- **A qué aplica** (`canVerifyRental`, `src/lib/rental-verification.ts`): Confirmadas, Activas y Finalizadas. Pendientes/Canceladas/En service no; una marca vieja no se muestra si la reserva dejó de ser verificable (`isRentalVerified`).
- **Detalle de la reserva**: `RentalVerificationSection` (todos ven el estado; solo admin ve el botón "Verificar reserva" / "Quitar" con confirmación y el historial). Acciones `verifyRental`/`unverifyRental` (`requireAdmin`, con guarda contra doble verificación concurrente). Los admins observadores también pueden (tienen permisos de admin).
- **Se desverifica sola ante cambios de plata** (`autoUnverifyRental`, `src/lib/rental-verification-server.ts`, deja `auto_unverified` con el motivo y "Sistema" como autor): pago nuevo (`addRentalPayment`), entrega/devolución (`saveHandover`/`saveReturn`), movimiento de Caja vinculado a la reserva (crear/editar/borrar/confirmar medio), resolución de garantía, seña nueva o cambio de total/pagado desde VikRentCar (sync), fusión de duplicado. **Si se agrega otro lugar que cambie la plata de una reserva, hay que llamar a este helper.** El sync nunca toca los campos de verificación por sí mismo.
- **Calendario**: tilde blanco con borde verde dentro de la barra + línea "Verificada por X · fecha" en el tooltip + entrada en la leyenda (no pisa el color de estado, el borde de pago ni el círculo de notas).
- **Listado de Alquileres**: filtro "Verificación: todas / verificadas / pendientes de verificar" (`?verif=`; pendientes = verificables sin verificar) y marca "Verificada" en cada fila.
- **Sin bloqueo por saldo**: un admin puede verificar una reserva con saldo pendiente (la verificación es un juicio suyo, no una validación automática).

## v73 — Mencionar (@) a un compañero en una nota de reserva genera una tarea

Pedido del dueño: poder mencionar a un integrante del equipo con @ en las notas de equipo de una reserva, convirtiendo la nota en una tarea para esa persona — completar la tarea resuelve la nota (y al revés). De paso, tareas opcionalmente vinculadas a una reserva (como ya eran a un vehículo). tsc/lint/764 tests en verde; **verificado de punta a punta con Playwright contra la base local** (mención → tarea creada y vinculada a la reserva → completar la tarea resuelve la nota; resolver la nota directo completa la tarea; picker manual de reserva en el alta de tareas). Migración `add_task_rental_link_and_mention` **aplicada en local, sin desplegar todavía**.

- **`MentionTextarea`** (`src/components/mention-textarea.tsx`): el textarea de notas de reserva gana autocompletado @ — mientras se tipea, busca el último "@" antes del cursor (sin espacios desde ahí, `activeMentionQuery`) y abre un desplegable con el equipo (`OPERATOR_FILTER`, igual criterio que "Asignado a" de Tareas). Elegir inserta "@Nombre " en el texto y dejar el id elegido en un input oculto (`mentionedUserId`) — el servidor nunca vuelve a parsear el texto, confía en ese id (validado contra `OPERATOR_FILTER`). Si después se edita el texto y se borra la mención, se invalida sola (compara contra el texto insertado). Lógica de parseo/inserción pura y testeada en `src/lib/mention.ts` (`activeMentionQuery`/`insertMention`/`matchMentionCandidates`), mismo patrón que el "/" de plantillas rápidas de WhatsApp (`quick-reply-match.ts`). `TeamNotesSection` (compartido con notas de vehículo) recibe `teamMembers` opcional — solo las notas de **reserva** lo pasan; notas de vehículo quedan sin mención, sin cambios.
  - **Bug real encontrado al verificar** (no al tipear a mano, sí con Playwright escribiendo rápido después de elegir la mención): el reposicionamiento del cursor con `requestAnimationFrame` corría DESPUÉS de que el siguiente carácter ya había llegado al textarea, insertándolo en la posición vieja del cursor y corrompiendo el texto (ej. "confirmar" → "onfirmarc"). Fix: el cursor se reposiciona en un `useLayoutEffect` (sincrónico con el commit del DOM, no con el siguiente frame) disparado por un contador en vez de por el valor mismo (para evitar el lint `react-hooks/set-state-in-effect` de limpiar el valor pendiente dentro del propio efecto).
- **`Task.rentalId`** (opcional, `src/lib/task-completion.ts`+`prisma/schema.prisma`, mismo criterio que `vehicleId` ya existente): el form de alta/edición de tareas (`/tasks`) suma un picker de reserva — reusa `RentalPicker`/`getRentalPickerOptions` de Caja (candidatas: reservadas/activas + devueltas hace ≤5 días), al que se le sumó soporte para `initial` (preseleccionar al editar una tarea que ya tiene reserva, aunque esa reserva ya no esté entre las candidatas recientes). `TaskRow`/`PendingTaskList`/`HomeTaskList`/el historial de completadas muestran el link a la reserva, igual que ya mostraban el vehículo. **No** se sumó `rentalId` a `TaskRecurrence` (plantilla de tareas repetidas): una reserva es puntual en el tiempo, no tiene sentido que una serie recurrente "sea de la misma reserva" para siempre — la primera ocurrencia sí lleva el vínculo, las siguientes no.
- **`Task.sourceRentalNoteId`** (`@unique`, FK a `RentalNote`): la tarea que genera una mención. `completeTaskTx` (`src/lib/task-completion.ts`, nuevo — antes esta lógica vivía directo en `completeTask`) queda como el único lugar que completa una tarea: idempotente, genera la próxima ocurrencia si es recurrente, y **si la tarea viene de una nota mencionada, resuelve también esa nota**. Se llama tanto desde `completeTask` (tasks/actions.ts) como desde `resolveRentalNote` (rentals/[id]/notes-actions.ts, la dirección inversa: resolver la nota completa la tarea) — un solo lugar con la lógica, las dos puertas de entrada quedan en sync. `addRentalNote` crea la nota y, si hay mención, la tarea, en la misma transacción.
- **Sin cambios en notas de vehículo** ni en el campo libre `notes` de la ficha del vehículo — el pedido era específico de reservas.

## v146 — Pestaña Pagos: la garantía separada de los pagos del alquiler

La pestaña Pagos de una reserva listaba todos los movimientos de Caja con el mismo formato: no se distinguía una garantía de un pago del auto, y una devolución de garantía (egreso) parecía un cobro más.
- Ahora hay bloques separados: **"Pagos del alquiler"**, con su total por moneda (lo cobrado real, igual que en Caja), y **"Garantía"**, en violeta, con "A devolver: $X" o "Cerrada" y un enlace a Caja → Garantías mientras esté activa.
- Dentro de Garantía cada fila dice qué es: recibida, devuelta al cliente (con signo menos) o cobrado de la garantía. Esto último es un ingreso real en Caja, pero no paga el alquiler (`guaranteeSourceId`).
- Los egresos sueltos vinculados a la reserva van en "Otros movimientos", con su descripción y signo menos.
- Regla pura en `src/lib/rental-payment-groups.ts` (4 tests). Solo cambia cómo se muestra: saldo, Caja y Reportes siguen igual. Sin migración.
- tsc/lint/1280 tests y build en verde. Probado a 375px en local, claro y oscuro, con una garantía activa y otra devuelta en parte. Sin desplegar todavía.

## v173 — Descargar confirmación de reserva (PDF) para el cliente

Botón "Descargar confirmación (PDF)" en el detalle de cualquier reserva (no en los bloqueos de service), con selector de idioma: Español, Português o English. Arranca en el idioma de la reserva. Es para mandárselo al cliente por WhatsApp. Solo lee: no guarda nada ni toca reservas, Caja, precios ni el bot.
- Ruta `GET /api/rentals/[id]/confirmation?lang=es|pt|en` (con sesión), descarga `confirmacion-<nro>-<idioma>.pdf`. Usa `@react-pdf/renderer`, el logo blanco y negro de `public/brand` y entra en una página. Código en `src/lib/booking-confirmation/`.
- Total, pagado y saldo salen de `computeRentalPayments`, lo mismo que el detalle. Un saldo a favor se imprime como $ 0.
- **Decisiones del dueño:** el desglose usa solo lo que tiene Andes (días × tarifa, packs de km, extras, extensiones cobradas) y se muestra **solo si suma el total**; si no, días y total. Andes no guarda traslado ni descuentos por reserva (el cupón viene sin monto), así que nunca se inventan esas líneas. Sin categoría del vehículo. Las reservas manuales llevan un código corto interno (últimos 6 caracteres del id). Sin los bloques "Incluido" ni "Entrega en el aeropuerto" del ejemplo.
- Lee solo los campos de `CONFIRMATION_RENTAL_SELECT`: nunca notas del equipo, info de la reserva, medios de pago ni datos bancarios. Los textos fijos están en `dictionary.ts`. El portugués no se suma a `Rental.language`.
- 11 tests (`booking-confirmation.test.ts`): la #3427 del ejemplo en los 3 idiomas, una con extras y saldo cero, otra con un descuento que no cierra, una reserva manual y el texto del PDF sin notas internas, CBU ni medio de pago. tsc/lint/1523 tests en verde. Probado a 375px en local con descarga real. **Desplegado** en Railway el 10/12/2026 (la ruta responde en producción y pide sesión).
- Pendiente: que el dueño descargue la #3427 real en los 3 idiomas y la compare con el ejemplo (desde local no hay acceso a la base de producción). Llegó solo el ejemplo en español; faltó el de portugués. Si aparece el logo verde, se reemplaza el blanco y negro.

## v174 — Comprobante arriba a la derecha y verificación compacta dentro de las notas

Pedido del dueño, para que el detalle de la reserva arranque por lo importante.
- **Comprobante de la reserva:** el PDF de v173 pasa del pie de "Datos de pago y retiro" al encabezado, como link chico debajo del estado (a la derecha, a la altura de "VikRentCar · orden #…"). Despliega Español / Português / English (el idioma de la reserva va marcado), cada uno descarga directo y el menú se cierra (`ConfirmationMenu`). No se muestra en los bloqueos de service.
- **Verificación:** deja de ser la tarjeta de arriba de todo y pasa al pie de "Notas del equipo", debajo de "Agregar nota", en una línea ("✓ Verificada · nombre · fecha" con "Quitar", o "Sin verificar por un admin" con un botón chico). `VerificationSection` suma `variant="inline"`; habitaciones sigue con la tarjeta. `TeamNotesSection` suma `footer` opcional (las notas de vehículos no cambian). Mismas acciones, permisos e historial.
- tsc/lint/1523 tests en verde. Probado a 375px en local como admin, claro y oscuro: menú, descarga en portugués, verificar y quitar. **Desplegado** en Railway el 10/12/2026.

## v188 — Reservas vencidas sin entregar: alerta en el Home y «Cancelar reserva»

En producción había 12 reservas "reservadas" con la fecha ya pasada, desde mayo (no-shows, duplicados de un alquiler que se cargó aparte, dos con pagos). No había forma de cerrarlas sin borrarlas.

- **Home:** una alerta ámbar plegada, «Reservas vencidas sin entregar (N)», con cliente, orden, auto y retiro de cada una, que lleva al detalle (`staleReservations` en `getDashboardData`: `reserved` con `endAt` pasado). Las vencidas sin auto dejan de figurar como «Reserva sin vehículo».
- **«Cancelar reserva»** (admin, `cancelRental` en `rentals/actions/cancel.ts`): en el pie del detalle, junto a «¿Es un duplicado?» y «Eliminar reserva», solo para reservas sin entregar. La deja «Cancelado» conservando pagos y notas, con un motivo opcional que queda como nota resuelta del equipo. Si es de la web, avisa que hay que cancelarla también en VikRentCar. El sync no la vuelve a "reservada". Revalida Reportes.
- Sin migración. **Verificado:** tsc, lint, build y tests (`cancel-rental.test.ts`). En local a 375px con Playwright: alerta, cancelación con motivo y nota guardada. Datos de prueba borrados.
- **Desplegado en Railway el 11/12/2026** (deploy de `9e4b40a`).
- **Pendiente del dueño:** revisar las 12 de producción y cancelarlas, fusionarlas o borrarlas.

## v204 — En el alta, la devolución arranca en la fecha del retiro

- En **Reservas → Nueva** (`rental-form.tsx`), al elegir el retiro, la devolución se completa con la misma fecha y hora, así el selector se abre en ese mes y solo hay que mover el día (pedido del dueño: antes había que buscar dos veces la fecha).
- La devolución sigue al retiro mientras el empleado no la toque. Una vez tocada, solo se corre si el retiro la pasa. Además lleva `min` = retiro.
- Si queda igual al retiro, el alta la rechaza como antes («La devolución debe ser posterior al retiro»).
- Sin migración. **Verificado:** tsc y lint. En local a 375px con Playwright: la devolución sigue al retiro, se respeta la editada y se corre cuando el retiro la pasa.
- **Desplegado en Railway el 13/12/2026** (deploy de `fe51b05`).

## v206 — Alta de reserva manual con precio, lugares y extras precargados

- **Pedido del dueño:** al crear una reserva en Andes no se podía cargar el costo, los lugares ni los extras.
- **Sección «Precio» nueva** en Reservas → Nueva (`rental-price-fields.tsx`):
  - **Lugares y traslado:** los lugares de retiro y devolución del modelo, con el traslado calculado como la web (mismo `useQuotePlaces` del presupuestador).
  - **Alquiler:** tarifa de la web por temporada, día + hora extra y descuento por alquiler largo (`estimateRent`, `src/lib/rental-price.ts`).
  - **Extras:** los opcionales de VikRentCar (`WpOptional`) con su precio, cantidad y si van por día. Solo aparece el pack de km del tipo del vehículo.
  - **Total:** suma de lo anterior. Debajo, cuánto queda con los descuentos por medio de pago.
  - Todo es editable. El alquiler sigue a las fechas hasta que se lo escribe a mano.
- **Decisiones del dueño:** extras tomados de la web; total de lista + alquiler largo + traslado; la seña no va en el alta (se carga con «Agregar pago»).
- **Dónde se guarda:** en los mismos `booking_*` que una orden de la web (precio por día, días, total, accesorios, mejora de seguro como flag, lugares). La entrega los precarga igual.
- **Detalle de la reserva:** «Datos de pago y retiro» muestra una fila «Extras» (también en las de la web). Las manuales dicen «Total de la reserva» en vez de «ref. VikRentCar».
- **Cambio interno:** `seasonsForDayAndCar` pasó a `src/lib/season-days.ts` (sin `server-only`). `calendar.ts` la reexporta.
- Sin migración. **Verificado:** tsc, lint, build y 1746 tests (14 nuevos en `rental-price.test.ts`). En local a 375px con Playwright y opcionales de prueba: alquiler 9 × $85.000 − 10 %, traslado al aeropuerto $27.500, extras por día y por cantidad, −5 % por transferencia, alquiler editado que no se pisa al cambiar fechas, rechazo por choque sin perder los lugares, alta sin auto, detalle y precarga de la entrega. Datos de prueba borrados.
- **Sin probar con datos reales:** en local no hay opcionales sincronizados. Si la silla de bebé no está cargada como opcional en VikRentCar, no aparece.
- Los packs de km se guardan como accesorio, igual que en las reservas de la web. La entrega no los pasa todavía al campo «Packs de KM» del contrato.
- **Desplegado en Railway el 13/12/2026** (deploy de `3a7a071`).

## v207 — Precio del alta con el descuento del efectivo + nombre del cliente en la orden de la web

- **Efectivo −10 % en «Precio»** (pedido del dueño): debajo del total, además de los descuentos de la web, una línea con lo que queda pagando todo con cada medio de Andes que tiene descuento opcional (`optionalDiscountPercent`, v145; sin cuentas Solo Finanzas ni Bitcoin). Es solo referencia: el total de la reserva queda sin descuento y el 10 % se aplica al cargar el pago, como en «Agregar pago» (`optionalDiscountLines`, `src/lib/rental-price.ts`).
- **Nombre del cliente en la orden de la web** (v201): Andes ya mandaba `kind` + `name` en cada cambio de fechas o de auto, pero cambiar solo el nombre no actualizaba la orden. Ahora `updateRentalDetails` llama a `scheduleRentalWebHold(…, { refreshName: true })`, que reenvía la misma orden con el nombre nuevo.
- **Revisado, sin cambios:** las órdenes de Andes van sin email (`custmail` vacío). El recordatorio automático de VikRentCar (`cronjobs/email_reminder.php`) saltea las órdenes sin email, y el plugin no dispara el email de confirmación (lo manda VikRentCar solo cuando la reserva entra por su propio flujo). Al cliente le llega lo de Andes: el PDF de confirmación (v173) y las actas.
- Sin migración. **Verificado:** tsc, lint, build y 1750 tests (+2 en `rental-price.test.ts`, +2 en `rental-web-hold/server.test.ts`). En local a 375px: $255.000 → «$229.500 pagando todo con Efectivo (−10 %…)». El cambio de nombre se probó con tests, no contra WordPress.
- **Desplegado en Railway el 13/12/2026** (deploy de `d1e037c`).

## v209 — Los packs de km de la reserva pasan al contrato de la entrega

- **Problema:** los packs de km comprados en la web (o elegidos en el alta manual, v206) quedaban mezclados en «Accesorios». La entrega no los cargaba en «Packs de KM», y la devolución no sumaba esos km: si el empleado no los cargaba a mano, se le cobraban como excedente.
- **Ahora:** las órdenes de la web y el alta manual guardan los packs aparte, en `Rental.bookingKmPacks` (cantidad) y `bookingKmPackPrice` (lo cobrado por pack). Los separa `kmPackKind` en `resolveOptionals` (sync) y `resolveExtras` (alta). «Accesorios» queda para el resto (silla de bebé, etc.).
- **Entrega:** precarga «Packs de KM» con esa cantidad (tope 20) y el precio por pack que pagó el cliente. Sin packs, sigue el precio de Condiciones. El total no cambia: lo que cambia es que el acta y la confirmación los muestran como «Km adicionales» en vez de accesorio, y la devolución suma los km.
- También: el detalle muestra «N packs de KM (+N km)» en «Extras»; la confirmación PDF antes de la entrega tiene una línea de packs; la fusión de duplicados copia los dos campos.
- Las reservas de la web ya importadas se corrigen solas en el próximo sync. Las ya entregadas no cambian (su contrato está guardado).
- Migración `booking_km_packs` (dos columnas nullable). **Verificado:** tsc, build y 1751 tests (`optionals`, `rental-price`, `booking-confirmation`). **Sin prueba en el navegador:** la base local quedó vacía por otro proceso (sin usuarios ni autos) y no se la volvió a cargar.
- **Desplegado en Railway el 13/12/2026** (deploy de `73cab21`; la migración corre en el Pre-Deploy).

## v219 — Las notas del equipo de la reserva no se pierden a medio escribir

- Pedido del dueño: lo mismo que v218 en el chat, en «Notas del equipo» de la reserva. Además del deploy, la nota se perdía cuando otro agregaba una (la sección se rearma por `key={teamNotes.length}`) o al irse de la pantalla.
- **Borrador** en el navegador (`andes:rental-note-draft:<id>`), con la @mención elegida: al volver, la nota sigue generando la tarea. Se borra al tocar «Agregar nota»; si el envío falla, lo escrito sigue en pantalla y la próxima tecla lo vuelve a guardar. Vive en `MentionTextarea` (prop `draftKey`), que lo recibe de `TeamNotesSection`; las notas de vehículo no cambian.
- **Pausa del refresco:** con algo escrito, el cuadro marca `data-hold-refresh` y el `AutoRefresh` de la reserva (solo corre con la pestaña WhatsApp abierta) recibe `buildId`, como el chat. Los helpers del borrador pasaron a `src/lib/client/local-draft.ts`, compartidos con el chat (misma clave: los borradores guardados siguen valiendo).
- Sin migraciones. tsc, lint y 1801 tests. Probado en local con build de producción a 375 px, con una conversación de prueba vinculada a una reserva (borrada después, con la nota y la tarea): nota con @mención recuperada tras recargar (texto y `mentionedUserId`); con la pestaña WhatsApp abierta y un rebuild en el medio, 35 s sin recargar; «Agregar nota» la guardó, dejó el cuadro vacío y sin borrador.
- **Desplegado** (5df2472, sin migraciones). Falta probarlo en producción con una nota real.

## v223 — Link a VikRentCar en las reservas manuales publicadas en la web

- El botón «Ver en VikRentCar» del encabezado de la reserva (y «Abrir la orden» de los comprobantes) solo salía con `wpBookingId`, que una reserva manual no tiene. Ahora usa también la orden que la ocupa en la web (`RentalWebHold.wpOrderId`, v201), que vuelve a null cuando se libera.
- Sin migraciones. Probado en local a 375 px con una orden de prueba (borrada después): el link abre `editorder` con el número de la orden. **Desplegado** (01504c8).

## v229 — Editar precio y extras de una reserva ya creada

- **Pedido del dueño:** después del alta no se podía tocar el precio ni los extras. Decisiones: **todas las reservas** (manuales y de la web) y **también con el auto entregado**.
- **«Editar precio y extras»** en Datos → Datos de pago y retiro (reservada o entregada): Alquiler (con «Usar» el cálculo de la web si difiere), el **mismo checklist de extras** que el alta, «Traslado y otros» (lo que falta para llegar al total guardado: traslado, cupón, ajustes; acepta negativo) y Total con los descuentos por medio de pago. Abrir y guardar sin tocar nada no cambia nada. En una reserva manual de un **auto de tercero** el bloque va dentro de «Editar datos de pago y retiro», con los días de las fechas del formulario (el alquiler no sigue a las fechas; los extras por día sí).
- **Dónde se guarda:** siempre en `Rental.pricing` (el contrato), que el sync no pisa y que saldo, confirmación, Reportes, Calendario y la entrega ya prefieren sobre `booking_*`. Se escribe el total y el saldo; precio por día/días y extras solo si cambiaron (un extra sacado queda en 0 para que la entrega no lo vuelva a precargar). La mejora de seguro cambia la franquicia si era la de Condiciones. Lógica pura en `src/lib/rental-price-edit.ts`, servidor en `rental-price-edit-server.ts` (`preparePriceEdit`/`savePriceEdit`); el checklist y el recuadro del total pasaron a `src/components/rentals/price-parts.tsx`, compartidos con el alta.
- **Historial** `RentalPriceEdit` («Cambios de precio» en la reserva: antes → después, qué cambió, quién). Con el auto entregado, el acta suma la fila «Cambio de precio después de la entrega» (como una extensión). Desverifica (`autoUnverifyRental`) y llama a `scheduleRentalWebHold`.
- **Reservas de la web:** `Rental.priceEditedAt` hace que `planWebOrderEdit` (v216) mande el total de Andes aunque no cambien fechas ni auto. Si después la web cambia su total, el sync deja el aviso de «cambió el total» también antes de la entrega (`shouldTrackTotalChange` acepta `reserved` cuando hay contrato).
- Migración `rental_price_edits` (`rentals.price_edited_at` + tabla). **Verificado:** tsc, lint, build y 1836 tests (+14 en `rental-price-edit.test.ts`, +2 en `web-order-edit`, ajustado `rental-total-change`). En local a 375 px con Playwright: manual (alquiler 400.000 → 350.000, silla afuera, 2 packs: $437.500 → $382.500, packs y accesorios en el contrato), de la web (traslado +$27.500; el envío a VikRentCar se intentó con el total solo y falló por falta de token local, como corresponde), entregada (+1 pack: total $420.000, saldo $320.000, historial «con el auto entregado») y tercero (silla + un día más: $165.000 → $170.000). Datos de prueba borrados. **Sin probar contra el WordPress real.**
- **Desplegado en Railway el 15/12/2026** (deploy de `9820ef6`; migración aplicada en el Pre-Deploy).

## v247 — El permiso de cruce a Chile vale un día de alquiler, no $1

- **Pedido del dueño:** en el alta manual el permiso de cruce a Chile figuraba a $1. En VikRentCar el opcional está cargado con costo 1 y la web de MDZ lo reemplaza al cotizar por el valor de un día (parche `MDZ-CHILE`, `mdz_chile_opt($opt, costo del alquiler, días)`, definido en el servidor de WordPress); Andes leía el 1 crudo de la tabla.
- **Regla** (`src/lib/sync/optionals.ts`): un opcional con «Chile» en el nombre (`isDayRentOptional`) vale **alquiler ÷ días × cantidad** (`dayRentFor` + `optionalLineAmount`); sin alquiler cargado, 0. El checklist lo muestra como «1 día de alquiler» y el importe sigue al alquiler que figura arriba.
- **Dónde:** alta manual (alquiler del formulario), «Editar precio y extras» (v229), presupuestos del Calendario (v230: el «Total estimado» es de lista, así que se le aplica el descuento por alquiler largo antes de dividir, `quoteDayRent` en `src/lib/quote-extras.ts`, pedido del dueño) y el sync de las órdenes de la web (`car_cost` de la orden → `bookingAccessoriesAmount`).
- Sin migración. **Verificado:** tsc, lint y 1914 tests (+ casos de Chile en `optionals`, `rental-price` y `quote-extras`). El dueño confirmó el nombre en producción: «Permiso de Cruce a Chile». El «día de alquiler» es solo el alquiler del auto: no incluye packs de km, otros extras ni traslado. **Sin verificar:** la pantalla en el navegador.

## v248 — Descuento acordado en la reserva (comprobante con el precio cerrado)

- **Pedido del dueño:** el comprobante que se manda por WhatsApp (v176) mostraba el total de lista: los descuentos por medio de pago (−5 % transferencia/cripto, −10 % efectivo) recién se aplican al cargar el pago, así que el cliente veía un total y un saldo más altos que lo acordado. **Decisión del dueño:** guardarlo en la reserva (entre elegirlo al enviar, mostrar todas las opciones o guardarlo).
- **«Descuento»** (% o $, `DiscountField`) en el alta manual y en «Editar precio y extras», sobre alquiler + traslado + extras, con atajos para los descuentos por medio de pago (los de la web y los opcionales de Andes, `discountPresets`). Lógica pura en `src/lib/agreed-discount.ts`.
- **Dónde se guarda:** `pricing.discount` (`amount`, `percent`, `label`) y `pricing.total` ya neto, así saldo, comprobante, Reportes y la entrega leen el total de siempre. En el alta solo se escribe el contrato si hay descuento (`bookingTotal` también neto). La entrega lo conserva si no cambian el total. Con descuento, el recuadro del total deja de ofrecer los de cada medio de pago (se descontaría dos veces).
- **Se ve en:** el comprobante PDF («Descuento (Transferencia o Cripto, 5 %) – $…» arriba del total; días y tarifa de un contrato sin esos datos salen de la reserva), la ficha (fila arriba del total), el historial de «Cambios de precio» y un aviso en la casilla del −10 % de «Agregar pago» si la reserva ya tiene descuento.
- Sin migración (JSON). **Verificado:** tsc, lint, build y 1937 tests (+7 en `agreed-discount.test.ts`, +3 en `rental-price-edit`, +1 en `booking-confirmation`). En local a 375 px con Playwright: alta desde un presupuesto con −5 % ($300.000 → $285.000, contrato con el descuento), ficha, PDF («Descuento (5 %) – $ 15.000 · Total $ 285.000 · Saldo $ 285.000»), «Editar precio» (abre con el −5 %, atajo −10 % → $270.000, historial) y el aviso en «Agregar pago». Datos de prueba borrados. **Desplegado en Railway el 17/12/2026** (deploy de `669bf0f`, junto con v250; migración aplicada en el Pre-Deploy). No se probó en producción.

## v274 — Cambiar fecha u horario y extender, en el mismo ícono

- **Pedido del dueño:** para corregir la devolución de una reserva había que ir a la pestaña Inspecciones («Modificar hora/lugar de devolución»), y desde «Datos de pago y retiro» no aparecía. El ícono de extender del encabezado ahora abre **«Fechas del alquiler»** con dos pestañas: **«Cambiar fecha u horario»** (corrección sin cargo, el mismo `EditScheduleForm` con `embedded`) y **«Extender»** (la extensión con cargo de siempre).
- El formulario sale de Inspecciones. En un alquiler manual de un auto de tercero, el cuadro trae el formulario completo (método de pago, idioma y precio, si no la acción los borraría) y «Editar datos de pago y retiro» sigue también en Datos.
- Al pasar a «Extender», la devolución de partida es la vigente (si recién se corrigió en la otra pestaña, arranca de la nueva).
- Sin migraciones. **Verificado:** tsc, lint, 2063 tests y en local a 375 px con Playwright (cambio de la devolución guardado, «Extender» con la fecha nueva, Inspecciones sin el formulario). Reserva de prueba devuelta a su fecha original.
- **Desplegado en Railway el 22/12/2026** (deploy de `a0f9992`, sin migraciones). Falta probarlo en producción con una reserva real.

## v276 — Enviar la reserva en dólares por WhatsApp

- **Pedido del dueño:** mandarle al cliente los datos de una reserva ya cargada, pero en dólares. **Decisión:** se convierte el precio de la reserva; no se recalcula con los precios en USD de Tarifas.
- **Botón «💵 Enviar la reserva en dólares»** en la pestaña WhatsApp de la reserva (si tiene un chat vinculado) y en la ficha de la reserva dentro del chat, junto a «Enviar comprobante». Abre una ventana donde se elige el idioma (es/pt/en, sugerido como el comprobante) y se ve el mensaje, que se puede corregir antes de enviar. Con la ventana de 24 h cerrada no se puede mandar.
- **Mensaje** (`buildUsdRentalMessage`, `src/lib/booking-confirmation/usd-message.ts`, con los textos en el diccionario del comprobante):
  - auto, retiro, devolución y días, como en el comprobante;
  - total, pagado y saldo de `computeRentalPayments` pasados con el dólar de precios de hoy, en dólares enteros; el saldo es total − pagado en USD para que la cuenta cierre;
  - la aclaración del dólar usado («$ 1.705» / «ARS 1,705») y de que en pesos vale la cotización del día del pago.
- La reserva no cambia: sigue en pesos. Sin migración.
- **Verificado:**
  - tsc, lint, build y 2080 tests (+4);
  - con Playwright a 375 px contra la base local, con un chat y un precio de prueba (borrados al terminar): sugiere inglés para una reserva en inglés, cambia a español, US$ 557 − 59 = 498 con $ 949.500 y $ 100.000 pagados, sin desborde; el envío muestra el error de «sin cuenta de WhatsApp», como corresponde en local.
- **Sin probar:** el envío real (sin Chakra en local).
- **Desplegado en Railway el 22/12/2026** (deploy de `20d4eab`, sin migraciones). Falta probarlo en producción con una reserva real.

## v277 — Reserva en dólares (parte 1: antes de la entrega) y el ícono $ con pestañas

- **Pedido del dueño:** pasar a dólares una reserva ya cargada (paso 4 del plan de precios en USD). **Decisiones (23/12/2026):** total y saldo en USD; un pago en pesos vale lo que vale en dólares al dólar de precios del día del pago; se pasa a mano, reserva por reserva; el contrato y el acta, en dólares (parte 2). Además pidió juntar en el ícono $ de la reserva los pagos, «Editar precio y extras» y el cambio de moneda.
- **Ícono $** (`RentalMoneyButton`): una ventana con las pestañas «Pagos» (el «Agregar pago» de siempre), «Precio y extras» (sale de «Datos de pago y retiro»; en un auto de tercero manual sigue dentro de «Editar datos de pago y retiro») y «Moneda» (solo antes de la entrega).
- **Moneda** (`src/lib/rental-currency.ts`, `changeRentalCurrency`): «Pasar a dólares» / «Volver a pesos» con el dólar de precios de hoy y una vista previa de total, pagado y saldo; se puede escribir el total a mano. En dólares, `pricing.currency = "usd"` y todos los importes del contrato son US$ (total en dólares enteros, franquicia también; el resto con centavos). Sin contrato, lo arma con el total de la orden.
- **Pagos:** las líneas siguen en pesos (`amount`, lo que va a Caja) y guardan su valor en dólares congelado (`usdValue`/`usdValueRate`): un pago en dólares vale lo pagado en dólares; uno en pesos, al dólar de precios de su día (`pricingRateAt`, por la fecha del movimiento de Caja). Todo lo que agrega, saca o cambia una línea fuera de la entrega pasa por `withPaymentLines` («Agregar pago», Caja → +Ingreso, borrar un movimiento, confirmar el medio, la seña importada de VikRentCar).
- **Se muestra en dólares:** la reserva (aviso «Falta pagar US$ … ($ … con el dólar de hoy)»), Calendario, Alquileres, la ficha de la reserva en el chat, el comprobante y «Enviar la reserva en dólares» (sin convertir), la API (`payments.currency`) y el bot. Caja → +Ingreso precarga el pendiente en pesos al dólar de hoy; la lectura de comprobantes compara en pesos; Reportes pasa el total a pesos al dólar de la conversión. El historial «Cambios de precio» guarda la moneda de cada total (migración `20261228120000_rental_price_edit_currency`).
- **Trabado mientras está en dólares** (`USD_RENTAL_BLOCKED`): la entrega (página, acción y el botón «Guardar e iniciar entrega»), las extensiones y sumar un cambio de total de VikRentCar. El total no se le manda a la orden de la web (sigue en pesos). El descuento en efectivo aplicado después (v200) no ofrece reservas en dólares.
- **Verificado:** tsc, lint, build y 2092 tests (+12); con Playwright a 375 px contra la base local (datos de prueba borrados al terminar): $ 1.000.000 con un pago de $ 170.550 → US$ 587, pagado US$ 100,03; precio a US$ 600; otro pago de $ 17.055 = US$ 10; la entrega redirige; volver a pesos da $ 1.023.000 con $ 187.605 pagados; volver a pasar mantiene el valor de cada pago; sin desbordes ni errores.
- **Desplegado en Railway el 23/12/2026** (deploy de `e31d83b`, con la migración `20261228120000_rental_price_edit_currency`). Falta probarlo en producción con la reserva del dueño.
- **Falta:** parte 2 (wizard de entrega, contrato y acta en dólares, antes del retiro de la reserva del dueño) y parte 3 (devolución, extensiones, condonar saldo y descuento en efectivo en dólares).

## v278 — Reserva en dólares (parte 2): entrega, contrato y acta en US$

- **Pedido del dueño:** parte 2 del plan de v277: que una reserva en dólares se pueda entregar y que el contrato y el acta salgan en dólares.
- **Wizard de entrega:** se destraba para las reservas en dólares (`currency` y `pricingFxRate` del wizard). En Condiciones, los ocho importes llevan «US$» y los precios que vienen de Configuración y del auto (tarifa, km extra, pack de km, franquicias, accesorios) se pasan a dólares al dólar de la conversión (`pricing.usdRate`). En Pago, un aviso explica la regla y cada línea dice «Salda US$ … del contrato»; un pago nuevo en pesos vale lo que vale al dólar de precios de hoy (el servidor lo vuelve a sellar al guardar, `stampUsdValue`) y Paga/saldo salen de `contractPaidTotal`. El recargo del medio y Caja siguen en pesos.
- **Al guardar** (`saveHandover`): conserva `currency`/`usdRate` en el contrato y recalcula pagado y saldo en dólares; si no hay dólar de precios cargado, la entrega no se guarda y lo avisa.
- **Contrato y acta** (`summaryConditions`, `src/lib/acta/index.ts`): los importes salen con `formatMoney` en la moneda de la reserva, las etiquetas pierden el «$» suelto (`pricingFieldLabel`) y cada pago se muestra con lo cobrado y lo que salda: «Otro — seña ($ 170.500) US$ 100» (`paymentLineRow`). Una reserva en pesos sale igual que antes.
- **Sigue trabado** (`USD_RENTAL_BLOCKED`, parte 3): la devolución (página, acción y el botón «Iniciar devolución») y las extensiones de una reserva en dólares ya entregada. El aviso de la reserva lo dice.
- **Verificado:** tsc, lint, build y 2095 tests (+3, `usd-handover.test.ts`); con Playwright a 375 px contra la base local (datos de prueba borrados al terminar): seña de $ 170.500, pasada a US$ 600; en el wizard Paga US$ 100, otro pago de $ 85.250 → Paga US$ 150 y saldo US$ 450; la firma y el acta PDF muestran «Total a pagar US$ 600 · Paga US$ 150 · Saldo US$ 450» y cada pago con sus pesos; Caja recibió los dos ingresos en pesos; la devolución redirige; sin errores. Sin migraciones.
- **Desplegado en Railway el 23/12/2026** (deploy de `ed665a6`, sin migraciones).
- **Falta:** parte 3 (devolución con la liquidación del acta, extensiones, condonar saldo y descuento en efectivo en dólares) **antes de la fecha de devolución de cualquier reserva entregada en dólares**.

## v279 — Reserva en dólares (parte 3): devolución, extensiones, condonar y descuento en efectivo

- **Pedido del dueño:** parte 3 del plan de v277: que una reserva en dólares entregada se pueda extender y devolver, y que la liquidación, el condonar saldo y el descuento en efectivo funcionen en dólares. Se destraba todo lo que v277/v278 dejaron con `USD_RENTAL_BLOCKED` (la constante ya no existe).
- **Devolución:** la liquidación sale del contrato, así que km extra, nafta, atraso, daños y garantía ya son US$. El wizard lo avisa en Liquidación, muestra cada pago con «Salda US$ …» y precarga el pendiente en pesos al dólar de precios de hoy. `saveReturn` sella cada pago nuevo con el dólar de hoy (`stampUsdValue`; una línea ya vinculada a Caja conserva su valor), suma la liquidación al total en US$ y calcula «Paga» con `contractPaidTotal`. Si no hay dólar de precios cargado, no guarda. La firma, el resumen y el acta (`settlement-section.tsx`, `settlementCurrency`) muestran la liquidación en US$ y cada pago con sus pesos.
- **Extensiones:** el cargo se escribe en la moneda del contrato («Cargo por la extensión (en dólares)», prefijo US$). El sugerido sale de la tarifa en US$ del contrato y nunca de la tarifa en pesos de la orden. Lo mismo vale para el cobro de una extensión detectada por el sync. Al cambiar la moneda de una reserva (antes de la entrega), también se convierten los cargos de sus extensiones.
- **Condonar saldo:** sin cambios en la lógica; el saldo y lo condonado se muestran en US$.
- **Descuento en efectivo aplicado después** (v200): en dólares se compara en pesos, al dólar del día de cada pago (o al de la conversión), y la línea pasa a saldar justo el saldo (`nextUsdValue`; deshacer vuelve el valor de antes, `previousUsdValue`). La lista de Caja → «Descuento en efectivo sin marcar» ya no suma pesos con dólares.
- **Sigue igual:** un cambio de total de la orden de VikRentCar no se suma a un contrato en dólares (se corrige en «Precio y extras»), y el total no se le manda a la web.
- **Verificado:** tsc, lint, build y 2098 tests (+3). Con Playwright a 375 px contra la base local (datos de prueba borrados al terminar): entrega en US$ 600 (60 por día, 100 km por día, km extra US$ 0,3); extensión de 5 días con US$ 300 sugeridos; devolución con 1.100 km, 1 día tarde y US$ 20 de nafta: liquidación US$ 90 + 60 + 20 = US$ 170; pago de $ 85.250 = US$ 50. Contrato US$ 1.070, pagado US$ 200, saldo US$ 870. Caja recibió los 3 ingresos en pesos y el acta PDF salió toda en US$. Descuento en efectivo: US$ 87,24 → 0 y deshacer. Condonar US$ 87,24 y deshacer. Sin errores. Sin migraciones.
- **Desplegado en Railway el 23/12/2026** (deploy de `87a8553`, sin migraciones). Falta probarlo en producción con la reserva del dueño.

## v280 — Los empleados pueden cancelar una reserva

- **Pedido del dueño:** que «Cancelar reserva» (v188, hasta ahora solo admin/Finanzas/Socio) también lo puedan usar los empleados.
- `cancelRental` (`rentals/actions/cancel.ts`) pasa de `requireAdmin` a `requireUser`, y la ficha muestra la sección a cualquier rol. Siguen las mismas reglas: solo una reserva `reserved` sin entrega, queda una nota resuelta con quién la canceló y el motivo, y la casilla «Cancelar también en la web» funciona igual para todos.
- **Sigue solo admin:** «Eliminar reserva» y «¿Es un duplicado?».
- `ROLE_ACCESS` actualizado (Empleado: «reservas (incluido cancelar una que no se entregó)»).
- **Verificado:** tsc, lint y `cancel-rental.test.ts` (5 tests, ahora con un empleado). Sin migraciones.

- **Desplegado en Railway el 23/12/2026** (deploy de `9336256`, sin migraciones).

## v281 — La garantía en el resumen de pagos de la reserva, con su estado

- **Pedido del dueño:** «en una reserva no veo nada de los pagos de la garantía»; quiere ver separados los pagos del alquiler y la garantía, dónde se pagó y si ya se devolvió.
- **Por qué no aparecía:** la separación existía desde v146, pero solo en la pestaña Pagos y solo si la garantía estaba cargada en Caja (línea de pago con «Es una garantía»). La sección «Garantía» de la entrega guarda el importe (`deductible`) y la forma (texto libre), y eso no crea ningún movimiento.
- **Datos → Datos de pago y retiro:** debajo de Total/Pagado/Saldo, una fila «Garantía» por cada garantía de Caja: importe, cuenta donde entró y un estado (`Sin devolver` / `Devuelta` / `Devuelta en parte`, con lo devuelto y lo cobrado / `Cobrada, no se devolvió`).
- **Pagos:** la toma lleva el mismo estado. El bloque va en orden (recibida → devuelta / cobrada) y el encabezado dice «Sin devolver: $X» o el estado. Si la reserva ya se entregó y no hay garantía en Caja pero la entrega anotó una, muestran «Anotada en la entrega» (importe y forma) con «sin cargar en Caja» y cómo cargarla. Sin color de alerta, porque un voucher de tarjeta no se carga.
- Lógica pura `rentalGuaranteeViews` / `agreedGuarantee` (`src/lib/rental-payment-groups.ts`, testeada). Lo devuelto y lo cobrado salen del resumen de la toma (`guaranteeReturnedAmount`/`guaranteeChargedAmount`) y, si falta, de los movimientos que generó.
- **Verificado:** tsc, lint y 2101 tests. Con Playwright a 375 px contra la base local: una garantía de $ 300.000 devuelta en parte ($ 250.000 + $ 50.000 cobrados) y otra anotada en la entrega ($ 500.000, voucher Visa) sin movimiento. Datos de prueba borrados al terminar. Sin migraciones.
- **Desplegado en Railway el 24/12/2026** (deploy de `fe31827`, sin migraciones). Falta mirarlo en producción con una reserva real que tenga garantía.

## v295 — Corregir el total de una reserva finalizada (solo admin)

- **Pedido del dueño:** una reserva ya devuelta quedó con un total más alto que lo acordado y no había cómo corregirlo: «Precio y extras» (v229) termina con la devolución, y condonar el saldo deja el total inflado en Reportes.
- **Ícono $ → «Corregir total»** (`CorrectTotalForm`, acción `correctRentalTotal`): solo admin o más, solo con la reserva finalizada y con total de contrato. Pide el total y un motivo; «Usar lo pagado» lo completa con lo cobrado, y muestra el saldo que queda antes de guardar.
- **Qué cambia:** total, saldo y Reportes; la reserva se desverifica y queda en «Cambios de precio» con autor y motivo. Si había un descuento acordado, se quita (ya no describe el total). **No cambia** Caja, los pagos, la inspección ni la liquidación. Tampoco se le manda a VikRentCar.
- **El acta no cambia:** `RentalPriceEdit.afterReturn` marca estas correcciones y el acta las descuenta (`pricingWithoutCorrections`), así un PDF regenerado sigue mostrando el total que firmó el cliente.
- Con un saldo condonado, primero hay que deshacer la condonación. Si el total cambió mientras el admin lo corregía, no se pisa.
- Migración `20261229120000_rental_price_edit_after_return`.
- **Verificado:** tsc, lint, build y tests (+14). Con Playwright a 375 px contra la base local: $ 650.000 → $ 400.000 con saldo 0, el acta sigue en $ 650.000, y un empleado no ve la opción. Datos de prueba borrados. **Sin desplegar todavía.**
