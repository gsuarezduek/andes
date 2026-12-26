import "server-only";
import { prisma } from "@/lib/prisma";
import { OVERDUE_HOLD_MS } from "@/lib/sync/unit-assignment-plan";
import { pickReturnConflicts, type UpcomingRental } from "@/lib/rental-return-conflicts-plan";

export type { ReturnConflict } from "@/lib/rental-return-conflicts-plan";

/**
 * Aviso de conflicto (v288): reservas que retiran en las próximas 24 h (o ya
 * deberían haber retirado) un auto que todavía no volvió de un alquiler con la
 * devolución vencida. El sync ya no les saca el auto en ese caso: este aviso
 * es lo que lo reemplaza. Misma ventana que `OVERDUE_HOLD_MS`.
 * Con `rentalId`, solo el de esa reserva (detalle de la reserva).
 */
export async function getReturnConflicts(opts: { rentalId?: string; now?: Date } = {}) {
  const now = opts.now ?? new Date();

  const late = (
    await prisma.rental.findMany({
      where: { status: "active", endAt: { lt: now }, vehicleId: { not: null } },
      select: { id: true, clientName: true, endAt: true, vehicleId: true },
    })
  ).flatMap((r) => (r.vehicleId ? [{ ...r, vehicleId: r.vehicleId }] : []));
  if (late.length === 0) return [];

  const rows = await prisma.rental.findMany({
    where: {
      ...(opts.rentalId ? { id: opts.rentalId } : {}),
      status: "reserved",
      vehicleId: { in: [...new Set(late.map((l) => l.vehicleId))] },
      startAt: { lt: new Date(now.getTime() + OVERDUE_HOLD_MS) },
      endAt: { gte: now },
    },
    select: { id: true, clientName: true, startAt: true, endAt: true, vehicleId: true },
  });
  const upcoming: UpcomingRental[] = rows.flatMap((r) => (r.vehicleId ? [{ ...r, vehicleId: r.vehicleId }] : []));

  const conflicts = pickReturnConflicts(upcoming, late, now);
  if (conflicts.length === 0) return [];
  const vehicles = await prisma.vehicle.findMany({
    where: { id: { in: [...new Set(conflicts.map((c) => c.vehicleId))] } },
  });
  const byId = new Map(vehicles.map((v) => [v.id, v]));
  return conflicts.flatMap((c) => {
    const vehicle = byId.get(c.vehicleId);
    return vehicle ? [{ ...c, vehicle }] : [];
  });
}
