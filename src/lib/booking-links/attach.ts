/**
 * Atribución de links de reserva (v172): cuando la orden de la web entra por el
 * sync, se busca el link del bot del que salió (mismo modelo, mismas fechas y
 * horarios, creada después del link). El link queda vinculado a la reserva, el
 * bloqueo se libera (ahora bloquea la reserva misma) y, si el chat no tenía
 * reserva vinculada, se le vincula esta.
 */
import "server-only";
import { prisma } from "@/lib/prisma";
import { vikRentCarUnixToUtc } from "@/lib/datetime";
import type { RawBooking } from "@/lib/sync/types";

/** Tolerancia entre relojes (Andes vs. WordPress) al comparar "creada después del link". */
const CLOCK_SLACK_MS = 5 * 60_000;
/** Un link más viejo que esto ya no se atribuye. */
const MAX_LINK_AGE_MS = 30 * 24 * 60 * 60_000;

export type LinkCandidate = { id: string; wpCarId: number | null; startAt: Date; endAt: Date; createdAt: Date };

/** El link del que salió una orden: el más reciente con el mismo modelo y rango, anterior a la orden. Puro. */
export function matchBookingLink<T extends LinkCandidate>(
  order: { idcar: number | null; startAt: Date; endAt: Date; createdAt: Date | null },
  candidates: T[],
): T | null {
  if (order.idcar == null) return null;
  const matches = candidates.filter(
    (c) =>
      c.wpCarId === order.idcar &&
      c.startAt.getTime() === order.startAt.getTime() &&
      c.endAt.getTime() === order.endAt.getTime() &&
      (order.createdAt == null || c.createdAt.getTime() <= order.createdAt.getTime() + CLOCK_SLACK_MS),
  );
  return matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

/** Vincula las órdenes del sync con sus links. Devuelve cuántas vinculó. Best-effort: lo llama el sync al final. */
export async function attachBookingLinks(bookings: RawBooking[], now = new Date()): Promise<number> {
  const orders = bookings.filter((b) => b.status !== "cancelled" && b.idcar != null);
  if (orders.length === 0) return 0;
  const candidates = await prisma.rentalQuote.findMany({
    where: {
      bookingToken: { not: null },
      bookedRentalId: null,
      isTest: false, // una prueba del simulador nunca se queda con una reserva real
      wpCarId: { in: [...new Set(orders.map((o) => o.idcar!))] },
      createdAt: { gt: new Date(now.getTime() - MAX_LINK_AGE_MS) },
    },
    select: { id: true, wpCarId: true, startAt: true, endAt: true, createdAt: true, holdUntil: true, conversationId: true },
  });
  if (candidates.length === 0) return 0;

  let attached = 0;
  const used = new Set<string>();
  for (const b of orders) {
    const link = matchBookingLink(
      {
        idcar: b.idcar,
        startAt: vikRentCarUnixToUtc(b.startUnix),
        endAt: vikRentCarUnixToUtc(b.endUnix),
        createdAt: b.createdUnix != null ? vikRentCarUnixToUtc(b.createdUnix) : null,
      },
      candidates.filter((c) => !used.has(c.id)),
    );
    if (!link) continue;
    const rental = await prisma.rental.findUnique({
      where: { wpBookingId: b.wpBookingId },
      select: { id: true, bookingLinkQuote: { select: { id: true } } },
    });
    if (!rental || rental.bookingLinkQuote) continue;
    used.add(link.id);
    await prisma.$transaction([
      prisma.rentalQuote.update({
        where: { id: link.id },
        data: {
          bookedRentalId: rental.id,
          bookedAt: now,
          ...(link.holdUntil && link.holdUntil > now ? { holdUntil: now } : {}),
        },
      }),
      ...(link.conversationId
        ? [
            prisma.whatsAppConversation.updateMany({
              where: { id: link.conversationId, rentalId: null },
              data: { rentalId: rental.id },
            }),
          ]
        : []),
    ]);
    attached++;
  }
  return attached;
}
