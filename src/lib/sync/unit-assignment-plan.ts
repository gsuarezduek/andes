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
  /**
   * El sync puede sacarla de la unidad: una reserva que eligió él y cuyo auto
   * ningún empleado cambió (`reserved` + `vehicleAutoAssigned` + sin
   * `vehicleEditedAt`). Mismo criterio que `relocateClashingAutoAssignments`.
   */
  movable?: boolean;
};

export type DateRange = { startAt: Date; endAt: Date };

/** Estados de `Rental` que ocupan el auto (mismo criterio que `findOverlappingRental`). */
export const BLOCKING_RENTAL_STATUSES = ["reserved", "active", "out_of_service"] as const;

/**
 * Cuánto se supone que sigue ocupado un auto con la devolución vencida, desde
 * el momento de la corrida (v192). No se sabe cuándo vuelve: se protegen las
 * reservas de las próximas 24 h, y el margen avanza con cada corrida mientras
 * nadie registre la devolución. Antes lo ocupaba sin fecha de fin, y un atraso
 * de minutos movía reservas de meses después.
 */
export const OVERDUE_HOLD_MS = 24 * 60 * 60 * 1000;

/** ¿Ocupa la unidad en el rango? */
function overlaps(slot: BusySlot, range: DateRange, now: Date): boolean {
  if (slot.startAt >= range.endAt) return false;
  const overdue = slot.status === "active" && slot.endAt < now;
  const endAt = overdue ? new Date(now.getTime() + OVERDUE_HOLD_MS) : slot.endAt;
  return endAt > range.startAt;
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

/**
 * ¿La unidad está ocupada en el rango por algo que el sync no puede mover? Un
 * alquiler en curso, un service, una reserva que vino de la web con esa unidad
 * o que eligió un empleado.
 */
export function isUnitHeldByOthers(
  vehicleId: string,
  busy: BusySlot[],
  range: DateRange,
  now: Date,
  excludeRentalId?: string,
): boolean {
  return busy.some(
    (s) => s.vehicleId === vehicleId && s.rentalId !== excludeRentalId && !s.movable && overlaps(s, range, now),
  );
}

export type UnitTarget = { vehicleId: string | null; autoAssigned: boolean };

/**
 * La web mandó una unidad concreta (`carindex`). VikRentCar no ve las unidades
 * que eligió Andes (ni las automáticas ni las de un empleado), así que puede
 * dar una unidad que en Andes ya está ocupada:
 * - libre, u ocupada solo por reservas automáticas → gana la web (las
 *   automáticas se reubican aparte);
 * - ocupada por algo que no se puede mover → no se toma: se elige otra libre
 *   del modelo como si la web no hubiera mandado unidad, o queda sin vehículo
 *   (alerta "Reserva sin disponibilidad" del Home).
 * `state` es lo que la reserva tiene hoy: si ya tenía una unidad automática
 * libre, se la deja.
 */
export function planWebUnit(
  webUnitId: string,
  state: AssignmentState,
  units: UnitCandidate[],
  busy: BusySlot[],
  range: DateRange,
  now: Date,
): UnitTarget {
  if (!isUnitHeldByOthers(webUnitId, busy, range, now, state.rentalId)) {
    return { vehicleId: webUnitId, autoAssigned: false };
  }
  // Una unidad que no eligió el sync era la de la web: no cuenta como propia.
  const current: AssignmentState = state.autoAssigned
    ? state
    : { rentalId: state.rentalId, vehicleId: null, autoAssigned: false };
  const change = planUnitAssignment(current, units, busy, range, now);
  return change ?? { vehicleId: current.vehicleId, autoAssigned: current.vehicleId != null };
}

/** Lo que el sync sabe al cambiar la unidad de una reserva, para el historial. */
export type SyncReasonContext = {
  /** Unidad que mandó la web (`carindex`), si mandó. */
  webUnitId: string | null;
  /** Nombre de esa unidad (solo se usa cuando no se la pudo tomar). */
  webUnitLabel?: string | null;
  previousVehicleId: string | null;
  /** La unidad anterior la había elegido el sync (no la web). */
  previousAutoAssigned?: boolean;
  target: UnitTarget;
};

/** Motivo legible de un cambio de unidad del sync (`RentalVehicleChange.reason`, v187). */
export function syncChangeReason(ctx: SyncReasonContext): string {
  const { webUnitId, target } = ctx;
  if (webUnitId != null && target.vehicleId === webUnitId) {
    if (ctx.previousVehicleId == null) return "Unidad elegida en la web.";
    // Venía de una unidad del sync: o la de la web quedó libre (v158) o la
    // web recién ahora eligió una. En los dos casos, esto es lo que pasó.
    if (ctx.previousAutoAssigned) return "Pasó a la unidad que eligió la web (está libre).";
    return "La web le asignó otra unidad a la orden.";
  }
  if (webUnitId != null) {
    const web = ctx.webUnitLabel ? ` (${ctx.webUnitLabel})` : "";
    return (
      `La unidad que eligió la web${web} está ocupada en Andes por un alquiler, un service o una reserva fija: ` +
      (target.vehicleId ? "se eligió otra libre del modelo." : "no queda otra libre del modelo en esas fechas.")
    );
  }
  if (target.vehicleId == null) return "No queda ninguna unidad libre del modelo en esas fechas.";
  if (ctx.previousVehicleId == null) return "Asignada automáticamente: primera unidad libre del modelo.";
  return "La unidad automática dejó de estar libre (o cambiaron el modelo o las fechas en la web): se eligió otra libre.";
}

/** Motivo de una reserva automática que se movió porque la web le dio su unidad a otra orden. */
export function relocationReason(ownerWpBookingId: number | null, movedTo: string | null): string {
  const order = ownerWpBookingId != null ? `la orden ${ownerWpBookingId}` : "otra orden";
  return (
    `La web le dio esta unidad a ${order}: ` +
    (movedTo ? "se pasó a otra libre del modelo." : "no queda otra libre del modelo en esas fechas.")
  );
}
