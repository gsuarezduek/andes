import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";

/**
 * Cruce de una multa con la reserva que tenía el auto (v251). Se usa la hora
 * real de entrega (inspección de entrega) y de devolución (`returnedAt` de la
 * inspección de devolución, o su firma); sin inspección, las fechas
 * programadas. Una reserva en curso llega hasta ahora.
 */

export type FineRentalCandidate = {
  id: string;
  status: string;
  startAt: Date;
  endAt: Date;
  /** Firma de la inspección de entrega. */
  handoverAt: Date | null;
  /** Hora real de devolución (o firma de la inspección de devolución). */
  returnedAt: Date | null;
};

export function rentalPeriod(r: FineRentalCandidate, now: Date): { start: Date; end: Date } {
  const start = r.handoverAt ?? r.startAt;
  const end = r.returnedAt ?? (r.status === "active" ? now : r.endAt);
  return { start, end };
}

/** Sin hora conocida, la multa abarca el día entero de Mendoza. */
export function fineWindow(occurredAt: Date, hasTime: boolean): { from: Date; to: Date } {
  if (hasTime) return { from: occurredAt, to: occurredAt };
  const from = mendozaWallTimeToUtc(`${formatDateInput(occurredAt)}T00:00`);
  return { from, to: new Date(from.getTime() + 24 * 60 * 60 * 1000 - 1) };
}

/** Mediodía de Mendoza de un día: cómo se guarda una multa sin hora. */
export function middayOf(dateKey: string): Date {
  return mendozaWallTimeToUtc(`${dateKey}T12:00`);
}

/**
 * Reservas cuyo período cubre la multa. Asigna solo si hay una; con dos
 * (multa sin hora el día de un cambio de cliente) queda para elegir a mano.
 */
export function matchFine(
  fine: { occurredAt: Date; hasTime: boolean },
  rentals: FineRentalCandidate[],
  now: Date,
): { rentalId: string | null; candidates: string[] } {
  const { from, to } = fineWindow(fine.occurredAt, fine.hasTime);
  const candidates = rentals
    .filter((r) => r.status === "active" || r.status === "finished")
    .filter((r) => {
      const { start, end } = rentalPeriod(r, now);
      return start <= to && end >= from;
    })
    .map((r) => r.id);
  return { rentalId: candidates.length === 1 ? candidates[0] : null, candidates };
}
