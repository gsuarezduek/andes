import "server-only";
import { prisma } from "@/lib/prisma";
import { overlappingBlockWhere } from "@/lib/vehicle-blocks/core";
import { logSyncVehicleChange } from "@/lib/rental-vehicle-changes";
import {
  BLOCKING_RENTAL_STATUSES,
  pickFreeUnit,
  planUnitAssignment,
  planWebUnit,
  relocationReason,
  type AssignmentChange,
  type AssignmentState,
  type BusySlot,
  type DateRange,
  type UnitCandidate,
  type UnitTarget,
} from "./unit-assignment-plan";

/**
 * Asignación automática de unidad a las reservas de VikRentCar que llegan sin
 * `carindex` (v133). La decisión es pura (`unit-assignment-plan.ts`); acá van
 * las queries.
 *
 * Unidades candidatas: las del modelo (`wpCarId`) no archivadas y no fuera de
 * servicio (un auto en el taller no tiene fecha de vuelta: mismo criterio que
 * la disponibilidad del bot).
 */
async function modelUnits(wpCarId: number): Promise<UnitCandidate[]> {
  return prisma.vehicle.findMany({
    where: { wpCarId, archivedAt: null, status: { not: "out_of_service" } },
    select: { id: true, wpCarIndex: true },
  });
}

/**
 * Lo que ocupa esas unidades en el rango. Los alquileres en curso entran
 * aunque su devolución ya haya vencido (el auto todavía no volvió; ver
 * `unit-assignment-plan.ts`).
 */
async function busySlots(vehicleIds: string[], range: DateRange): Promise<BusySlot[]> {
  if (vehicleIds.length === 0) return [];
  const rows = await prisma.rental.findMany({
    where: {
      vehicleId: { in: vehicleIds },
      status: { in: [...BLOCKING_RENTAL_STATUSES] },
      startAt: { lt: range.endAt },
      OR: [{ endAt: { gt: range.startAt } }, { status: "active" }],
    },
    select: {
      id: true,
      vehicleId: true,
      status: true,
      startAt: true,
      endAt: true,
      vehicleAutoAssigned: true,
      vehicleEditedAt: true,
    },
  });
  // Bloqueos del auto (v198): ocupan la unidad y el sync nunca los mueve.
  const blocks = await prisma.vehicleBlock.findMany({
    where: { vehicleId: { in: vehicleIds }, ...overlappingBlockWhere(range.startAt, range.endAt) },
    select: { id: true, vehicleId: true, startAt: true, endAt: true },
  });
  return [
    ...rows.map((r) => ({
      rentalId: r.id,
      vehicleId: r.vehicleId!,
      status: r.status,
      startAt: r.startAt,
      endAt: r.endAt,
      movable: r.status === "reserved" && r.vehicleAutoAssigned && r.vehicleEditedAt == null,
    })),
    ...blocks.map((b) => ({
      rentalId: `block:${b.id}`,
      vehicleId: b.vehicleId,
      status: "blocked",
      startAt: b.startAt,
      endAt: b.endAt,
      movable: false,
    })),
  ];
}

/** Qué vehículo le corresponde a una reserva sin unidad de la web (`null` = no tocar). */
export async function planAutoAssignment(
  state: AssignmentState,
  wpCarId: number | null,
  range: DateRange,
): Promise<AssignmentChange> {
  if (wpCarId == null) return null;
  // Con una unidad de la web o de un empleado no hay nada que consultar.
  if (state.vehicleId != null && !state.autoAssigned) return null;
  const units = await modelUnits(wpCarId);
  const busy = await busySlots(
    units.map((u) => u.id),
    range,
  );
  return planUnitAssignment(state, units, busy, range, new Date());
}

/**
 * Qué unidad le queda a una reserva para la que la web mandó una unidad
 * concreta (`webUnitId`): esa, salvo que en Andes ya esté ocupada por algo que
 * no se puede mover (ver `planWebUnit`).
 */
export async function resolveWebUnit(
  webUnitId: string,
  wpCarId: number | null,
  state: AssignmentState,
  range: DateRange,
): Promise<UnitTarget> {
  const units = wpCarId == null ? [] : await modelUnits(wpCarId);
  // La unidad de la web entra aunque esté fuera de servicio o archivada: lo
  // que hay que saber es si está ocupada.
  const vehicleIds = [...new Set([webUnitId, ...units.map((u) => u.id)])];
  const busy = await busySlots(vehicleIds, range);
  return planWebUnit(webUnitId, state, units, busy, range, new Date());
}

/**
 * La web mandó una unidad concreta para una reserva: si choca con reservas a
 * las que el sync les había elegido esa misma unidad, se las mueve a otra
 * libre (o quedan sin vehículo, con la alerta del Home). Nunca toca una
 * asignación de la web ni de un empleado (`vehicleEditedAt`).
 */
export async function relocateClashingAutoAssignments(
  vehicleId: string,
  range: DateRange,
  ownerRentalId: string,
): Promise<void> {
  const clashing = await prisma.rental.findMany({
    where: {
      vehicleId,
      vehicleAutoAssigned: true,
      vehicleEditedAt: null,
      status: "reserved",
      id: { not: ownerRentalId },
      startAt: { lt: range.endAt },
      endAt: { gt: range.startAt },
    },
    select: { id: true, bookingWpCarId: true, startAt: true, endAt: true },
    orderBy: { startAt: "asc" },
  });
  if (clashing.length === 0) return;
  const owner = await prisma.rental.findUnique({ where: { id: ownerRentalId }, select: { wpBookingId: true } });
  for (const r of clashing) {
    const change = await planAutoAssignment(
      { rentalId: r.id, vehicleId, autoAssigned: true },
      r.bookingWpCarId,
      { startAt: r.startAt, endAt: r.endAt },
    );
    // Sin modelo conocido no hay a dónde moverla: se saca de la unidad.
    const next = change ?? (r.bookingWpCarId == null ? { vehicleId: null, autoAssigned: false } : null);
    if (next) {
      await prisma.rental.update({
        where: { id: r.id },
        data: { vehicleId: next.vehicleId, vehicleAutoAssigned: next.autoAssigned },
      });
      await logSyncVehicleChange({
        rentalId: r.id,
        fromVehicleId: vehicleId,
        toVehicleId: next.vehicleId,
        reason: relocationReason(owner?.wpBookingId ?? null, next.vehicleId),
      });
    }
  }
}

/**
 * De las reservas sin vehículo, cuáles no tienen ninguna unidad libre de su
 * modelo en sus fechas (alerta "Reserva sin disponibilidad" del Home). Un
 * modelo sin unidades cargadas en Andes no cuenta como falta de
 * disponibilidad: es una reserva sin vehículo común.
 */
export async function rentalsWithoutAvailability(
  rentals: { id: string; bookingWpCarId: number | null; startAt: Date; endAt: Date }[],
): Promise<Set<string>> {
  const result = new Set<string>();
  const now = new Date();
  const unitsByModel = new Map<number, UnitCandidate[]>();
  for (const r of rentals) {
    if (r.bookingWpCarId == null) continue;
    let units = unitsByModel.get(r.bookingWpCarId);
    if (!units) {
      units = await modelUnits(r.bookingWpCarId);
      unitsByModel.set(r.bookingWpCarId, units);
    }
    if (units.length === 0) continue;
    const range = { startAt: r.startAt, endAt: r.endAt };
    const busy = await busySlots(
      units.map((u) => u.id),
      range,
    );
    if (pickFreeUnit(units, busy, range, now, r.id) == null) result.add(r.id);
  }
  return result;
}
