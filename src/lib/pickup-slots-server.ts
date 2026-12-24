/**
 * Consulta de los turnos de entrega (v282). La regla y el cálculo están en
 * `pickup-slots.ts` (puro); acá solo se traen los retiros que cuentan.
 */
import "server-only";
import { prisma } from "@/lib/prisma";
import { activeHoldWhere } from "@/lib/booking-links/web";
import { computePickupSlotStatus, pickupSlotQueryWindow, type PickupSlotStatus } from "@/lib/pickup-slots";

/**
 * Estados de reserva cuyo retiro ocupa un turno. Quedan afuera siempre
 * `cancelled`, `out_of_service` (placeholder de un service, no es una entrega)
 * y `finished`. Las devoluciones (`endAt`) nunca cuentan.
 */
export const PICKUP_SLOT_RENTAL_STATUSES = ["reserved", "active"] as const;

/**
 * Turno de entrega de `pickupAt`: cuenta los retiros (`startAt`) de las
 * reservas vigentes, tengan o no unidad asignada y sin importar el lugar, y
 * los de los links de reserva del bot vigentes (`activeHoldWhere`: sin los de
 * prueba ni los que ya se reservaron en la web, que ya cuentan como reserva).
 *
 * `ignoreHoldsOfConversationId`: el link de ese chat no le cuenta a él mismo,
 * porque uno nuevo lo reemplaza (mismo criterio que `findAvailableVehicles`).
 */
export async function getPickupSlotStatus(
  pickupAt: Date,
  options: { now: Date; ignoreHoldsOfConversationId?: string | null },
): Promise<PickupSlotStatus> {
  const { from, to } = pickupSlotQueryWindow(pickupAt);
  const startAt = { gte: from, lt: to };
  const ignore = options.ignoreHoldsOfConversationId;
  const [rentals, holds] = await Promise.all([
    prisma.rental.findMany({
      where: { status: { in: [...PICKUP_SLOT_RENTAL_STATUSES] }, startAt },
      select: { startAt: true },
    }),
    prisma.rentalQuote.findMany({
      where: {
        ...activeHoldWhere(options.now),
        startAt,
        // `conversationId` es nullable: un `not` solo descartaría también los links sin chat.
        ...(ignore ? { OR: [{ conversationId: null }, { conversationId: { not: ignore } }] } : {}),
      },
      select: { startAt: true },
    }),
  ]);
  return computePickupSlotStatus(pickupAt, [...rentals, ...holds].map((r) => r.startAt), { now: options.now });
}
