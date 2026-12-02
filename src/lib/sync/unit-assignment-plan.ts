/**
 * Elección de unidad física para una reserva de VikRentCar que llegó sin
 * `carindex` (la web no eligió unidad). Lógica pura: recibe las unidades del
 * modelo y lo que las ocupa; las queries viven en `unit-assignment.ts`.
 */

export type UnitCandidate = { id: string; wpCarIndex: number | null };

/** Algo que ocupa una unidad: reserva, alquiler en curso o bloqueo de service. */
export type BusySlot = {
  rentalId: string;
  vehicleId: string;
  status: string;
  startAt: Date;
  endAt: Date;
};

export type DateRange = { startAt: Date; endAt: Date };

/** Estados de `Rental` que ocupan el auto (mismo criterio que `findOverlappingRental`). */
export const BLOCKING_RENTAL_STATUSES = ["reserved", "active", "out_of_service"] as const;

/**
 * ¿Ocupa la unidad en el rango? Un alquiler en curso con la devolución vencida
 * ocupa el auto sin fecha de fin: no se sabe cuándo vuelve.
 */
function overlaps(slot: BusySlot, range: DateRange, now: Date): boolean {
  if (slot.startAt >= range.endAt) return false;
  if (slot.status === "active" && slot.endAt < now) return true;
  return slot.endAt > range.startAt;
}

export function isUnitFree(
  vehicleId: string,
  busy: BusySlot[],
  range: DateRange,
  now: Date,
  excludeRentalId?: string,
): boolean {
  return !busy.some(
    (s) => s.vehicleId === vehicleId && s.rentalId !== excludeRentalId && overlaps(s, range, now),
  );
}

/** Primera unidad libre en todo el rango, por número de unidad (1, 2, 3…). */
export function pickFreeUnit(
  units: UnitCandidate[],
  busy: BusySlot[],
  range: DateRange,
  now: Date,
  excludeRentalId?: string,
): string | null {
  const ordered = [...units].sort((a, b) => (a.wpCarIndex ?? Infinity) - (b.wpCarIndex ?? Infinity));
  return ordered.find((u) => isUnitFree(u.id, busy, range, now, excludeRentalId))?.id ?? null;
}

export type AssignmentState = {
  rentalId?: string;
  vehicleId: string | null;
  /** La unidad actual la eligió el sync (se puede mover). */
  autoAssigned: boolean;
};

/** `null` = no tocar el vehículo de la reserva. */
export type AssignmentChange = { vehicleId: string | null; autoAssigned: boolean } | null;

/**
 * Qué hacer con el vehículo de una reserva que la web manda sin unidad:
 * - sin vehículo → la primera unidad libre (si no hay, queda sin vehículo);
 * - con una unidad que eligió el sync → se mantiene mientras siga libre y sea
 *   del modelo; si no (la web ocupó esa unidad, cambiaron las fechas o el
 *   modelo), se busca otra, y si no hay se saca (alerta en el Home);
 * - con una unidad que vino de la web o de un empleado → no se toca.
 */
export function planUnitAssignment(
  state: AssignmentState,
  units: UnitCandidate[],
  busy: BusySlot[],
  range: DateRange,
  now: Date,
): AssignmentChange {
  if (state.vehicleId != null && !state.autoAssigned) return null;

  if (state.vehicleId != null) {
    const stillValid =
      units.some((u) => u.id === state.vehicleId) &&
      isUnitFree(state.vehicleId, busy, range, now, state.rentalId);
    if (stillValid) return null;
  }

  const picked = pickFreeUnit(units, busy, range, now, state.rentalId);
  if (picked === state.vehicleId) return null;
  if (picked == null && state.vehicleId == null) return null;
  return { vehicleId: picked, autoAssigned: picked != null };
}
