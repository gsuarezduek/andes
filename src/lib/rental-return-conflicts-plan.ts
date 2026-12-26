/**
 * Aviso «El auto todavía no volvió» (v288). Lógica pura: qué reservas esperan
 * un auto que sigue en un alquiler con la devolución vencida. Las queries
 * viven en `rental-return-conflicts.ts`.
 */
import { OVERDUE_HOLD_MS } from "@/lib/sync/unit-assignment-plan";

export type LateRental = { id: string; clientName: string; endAt: Date; vehicleId: string };
export type UpcomingRental = { id: string; clientName: string; startAt: Date; endAt: Date; vehicleId: string };

export type ReturnConflict = UpcomingRental & {
  /** El alquiler en curso del mismo auto, con la devolución vencida. */
  late: LateRental;
};

/**
 * Reservas que retiran antes de `now + OVERDUE_HOLD_MS` (o ya deberían haber
 * retirado, sin haber terminado) un auto con una devolución vencida. Si hay
 * más de un vencido en el mismo auto (no debería), se toma el más atrasado.
 */
export function pickReturnConflicts(upcoming: UpcomingRental[], late: LateRental[], now: Date): ReturnConflict[] {
  const until = now.getTime() + OVERDUE_HOLD_MS;
  const lateByVehicle = new Map<string, LateRental>();
  for (const l of late) {
    if (l.endAt >= now) continue;
    const prev = lateByVehicle.get(l.vehicleId);
    if (!prev || l.endAt < prev.endAt) lateByVehicle.set(l.vehicleId, l);
  }
  return upcoming
    .filter((r) => r.startAt.getTime() < until && r.endAt >= now)
    .flatMap((r) => {
      const l = lateByVehicle.get(r.vehicleId);
      return l && l.id !== r.id ? [{ ...r, late: l }] : [];
    })
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
}
