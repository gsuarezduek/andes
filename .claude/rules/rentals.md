---
paths:
  - "src/app/*/rentals/**"
  - "src/components/rentals/**"
  - "src/lib/rental-*"
  - "src/lib/rental-*/**"
  - "src/lib/contract.ts"
  - "src/lib/agreed-discount.ts"
  - "src/lib/day-rate*"
  - "src/lib/booking-*"
  - "src/lib/booking-*/**"
  - "src/lib/vehicle-blocks/**"
  - "src/lib/web-order-edit/**"
  - "src/lib/late-return.ts"
  - "src/lib/pickup-*"
  - "src/lib/quote-*"
  - "src/lib/calendar.ts"
  - "src/app/*/calendar/**"
  - "src/app/*/rooms/**"
  - "src/lib/sync/**"
  - "src/lib/dashboard.ts"
  - "src/lib/api/tools/**"
  - "src/lib/whatsapp/bot/**"
---

# Reservas: auto, fechas, precio y pagos

- **Pre-reservas de links del bot** (v172): todo control nuevo de "auto ocupado" suma las pre-reservas vigentes con `activeHoldWhere` (`src/lib/booking-links/web.ts`), que ya excluye las de prueba.
- **Bloqueos de autos** (v198, `VehicleBlock`): todo control nuevo de "auto ocupado" suma también los bloqueos con `overlappingBlockWhere` (`src/lib/vehicle-blocks/core.ts`). Las órdenes de VikRentCar con `andesBlockId` nunca se importan como reservas.
- **Reservas manuales en la web** (v201, `RentalWebHold`) **y reservas de la web cambiadas en Andes** (v216, `RentalWebEdit`): un lugar nuevo que cambie fechas, auto o estado de una reserva llama a `scheduleRentalWebHold` (`src/lib/rental-web-hold/server.ts`), que también manda el cambio a la orden de VikRentCar; si no, la web recién se entera en el próximo sync. Un auto que elige un empleado marca `vehicleEditedAt` (si no, no se manda) y unas fechas cambiadas, `datesEditedAt`; salvo la hora de retiro sola con el auto entregado (v293): marcarla haría que el sync deje de traer las extensiones cargadas en VikRentCar.
- **Auto de una reserva:** un lugar nuevo que se lo cambie registra el cambio con `logVehicleChange` (`src/lib/rental-vehicle-changes.ts`) y, si lo elige un empleado, marca `vehicleEditedAt` y apaga `vehicleAutoAssigned`. `clientEditedAt` solo congela los datos del cliente, no la unidad (v187).
- **Borrar una reserva** (`src/app/(app)/rentals/actions/delete.ts`): todo modelo nuevo con FK obligatoria a `Rental` se suma a la transacción de borrado.
- **Precio de una reserva:** el contrato (`Rental.pricing`, con total) manda sobre los `booking_*` de la orden en todo lo que muestre o sume precio o extras. Editarlo después del alta va por `preparePriceEdit`/`savePriceEdit` (`src/lib/rental-price-edit-server.ts`, v229), que deja historial y desverifica. Con la reserva finalizada solo se corrige el total, por `correctRentalTotal` (admin, v295): marca `afterReturn` para que el acta siga mostrando el total firmado.
- **Precio de hoy de un auto** (v292): sale de `currentDayRate` (`src/lib/day-rate.ts`) con los datos de `getDayRates`, y al cotizador van esas mismas `seasonRows`. Nunca leer `Vehicle.dailyRate` directo: en un auto propio es una copia que queda vieja hasta el próximo sync (solo vale en uno de tercero, donde se carga a mano).
- **Descuento acordado** (v248, `pricing.discount`): `pricing.total` ya viene neto. Un lugar nuevo que arme el total de una reserva desde sus partes resta `discount.amount`; uno que reescriba `pricing` entero (como la entrega) lo conserva.
- **Líneas de pago vinculadas a Caja** (`RentalPayment.cashMovementId`): la versión guardada en la reserva manda sobre la de cualquier borrador o formulario (`mergeLinkedPayments` en `src/lib/contract.ts`), y solo se anulan eliminando el movimiento en Caja (v144).
