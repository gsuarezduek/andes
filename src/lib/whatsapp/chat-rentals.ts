import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { computeRentalPayments } from "@/lib/rental-payments";
import { groupRentalMovements } from "@/lib/rental-payment-groups";
import { rentalIdsByPhone } from "@/lib/whatsapp/conversations";
import { rentalToday } from "@/lib/whatsapp/triage";
import { isRentalOverdue } from "@/lib/rental-ui";

const SELECT = {
  id: true,
  clientName: true,
  status: true,
  bookingConfirmed: true,
  wpBookingId: true,
  webHold: { select: { wpOrderId: true } },
  language: true,
  startAt: true,
  endAt: true,
  bookingModel: true,
  bookingPickupPlace: true,
  bookingReturnPlace: true,
  pricing: true,
  bookingTotal: true,
  bookingPaid: true,
  vehicle: { select: { name: true, brand: true, model: true, plate: true } },
  cashMovements: {
    select: {
      type: true,
      amount: true,
      currency: true,
      isGuarantee: true,
      guaranteeSourceId: true,
      guaranteeResolvedAt: true,
    },
  },
  inspections: {
    where: { type: "return_" },
    select: { damages: { select: { id: true, description: true, repaired: true } } },
  },
  teamNotes: { where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, text: true } },
} satisfies Prisma.RentalSelect;

/** En curso, después reservada (la más próxima), después las terminadas (la más reciente). */
const STATUS_ORDER: Record<string, number> = { active: 0, reserved: 1, finished: 2, cancelled: 3 };

/**
 * Reservas del cliente de un chat, la más relevante primero: la vinculada y las
 * que tienen el mismo teléfono. Solo las del teléfono que coincide exacto (ver
 * `phoneDigitForms`), así que la ficha puede mostrarse sin vincular a mano.
 */
export async function getChatRentals(c: { rentalId: string | null; phoneE164: string }, now = new Date()) {
  const ids = await rentalIdsByPhone(c.phoneE164);
  if (c.rentalId && !ids.includes(c.rentalId)) ids.push(c.rentalId);
  if (ids.length === 0) return [];
  const rentals = await prisma.rental.findMany({
    where: { id: { in: ids }, status: { not: "out_of_service" } },
    orderBy: { startAt: "desc" },
    take: 10,
    select: SELECT,
  });
  return rentals
    .map(({ cashMovements, inspections, teamNotes, pricing, bookingTotal, bookingPaid, ...r }) => {
      const groups = groupRentalMovements(cashMovements.map((m) => ({ ...m, amount: Number(m.amount) })));
      return {
        ...r,
        linked: r.id === c.rentalId,
        today: rentalToday(r, now),
        overdue: isRentalOverdue(r.status, r.startAt, r.endAt, now),
        payments: computeRentalPayments({ pricing, bookingTotal, bookingPaid }),
        guaranteeHeld: groups.guaranteeHeld,
        guaranteeTaken: groups.guarantee.length > 0,
        newDamages: inspections.flatMap((i) => i.damages),
        pendingNotes: teamNotes,
      };
    })
    .sort((a, b) => {
      const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (byStatus !== 0) return byStatus;
      const byDate = a.startAt.getTime() - b.startAt.getTime();
      return a.status === "reserved" ? byDate : -byDate;
    });
}

export type ChatRental = Awaited<ReturnType<typeof getChatRentals>>[number];
