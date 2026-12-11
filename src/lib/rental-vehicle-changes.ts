import "server-only";
import type { Prisma, PrismaClient, RentalVehicleChangeSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";

/**
 * Historial de cambios de auto de una reserva (v187, `RentalVehicleChange`):
 * cada vez que el sync o un empleado le pone, cambia o saca la unidad, queda
 * una fila con la unidad anterior, la nueva, quién y por qué. Antes no había
 * forma de saber quién había movido una reserva (caso KWID OE, v158).
 */

/** Autor de los cambios que hace el sync (no hay usuario detrás). */
export const SYNC_ACTOR_NAME = "Sync de VikRentCar";

type Db = Prisma.TransactionClient | PrismaClient;

export type VehicleChangeInput = {
  rentalId: string;
  fromVehicleId: string | null;
  toVehicleId: string | null;
  source: RentalVehicleChangeSource;
  reason: string;
  /** Empleado que hizo el cambio; sin él, el autor es el sync. */
  actor?: { id: string; name: string };
};

/** "Apodo · PATENTE" de cada auto, para congelarlo en el historial. */
export async function vehicleLabels(ids: (string | null)[], db: Db = prisma): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id != null))];
  if (wanted.length === 0) return new Map();
  const vehicles = await db.vehicle.findMany({
    where: { id: { in: wanted } },
    select: { id: true, name: true, brand: true, model: true, plate: true },
  });
  return new Map(vehicles.map((v) => [v.id, vehicleLabelWithPlate(v)]));
}

/** Registra el cambio; no hace nada si la unidad no cambió. */
export async function logVehicleChange(input: VehicleChangeInput, db: Db = prisma): Promise<void> {
  if (input.fromVehicleId === input.toVehicleId) return;
  const labels = await vehicleLabels([input.fromVehicleId, input.toVehicleId], db);
  await db.rentalVehicleChange.create({
    data: {
      rentalId: input.rentalId,
      fromVehicleId: input.fromVehicleId,
      fromVehicleName: input.fromVehicleId ? (labels.get(input.fromVehicleId) ?? null) : null,
      toVehicleId: input.toVehicleId,
      toVehicleName: input.toVehicleId ? (labels.get(input.toVehicleId) ?? null) : null,
      source: input.source,
      reason: input.reason,
      createdById: input.actor?.id ?? null,
      createdByName: input.actor?.name ?? SYNC_ACTOR_NAME,
    },
  });
}

/**
 * Lo mismo, para el sync: el historial es un registro de apoyo, así que si
 * falla no corta la corrida (el cambio de unidad ya quedó guardado).
 */
export async function logSyncVehicleChange(input: Omit<VehicleChangeInput, "source" | "actor">): Promise<void> {
  try {
    await logVehicleChange({ ...input, source: "sync" });
  } catch (e) {
    console.error(`[sync] no se pudo registrar el cambio de unidad de ${input.rentalId}:`, e);
  }
}
