import "server-only";
import { Prisma, type UserRole } from "@prisma/client";
import type { QuoteExtra } from "@/lib/quote-extras";
import type { Currency } from "@/lib/currency";
import { hasAdminAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";

export type QuoteInput = {
  vehicleId: string;
  startAt: Date;
  endAt: Date;
  clientName: string | null;
  note: string | null;
  estimatedTotal: number | null;
  pickupPlaceId: number | null;
  pickupPlaceName: string | null;
  returnPlaceId: number | null;
  returnPlaceName: string | null;
  deliveryFee: number | null;
  /** Extras de la web (v230), con importe congelado. */
  extras: QuoteExtra[];
  /** Descuento acordado (v249): un % o un monto fijo, nunca los dos. */
  discountPercent?: number | null;
  discountAmount?: number | null;
  /** Moneda (v275) y, en dólares, el dólar de precios con que se pasaron traslado y extras. */
  currency?: Currency;
  fxRate?: number | null;
  conversationId: string | null;
};

function quoteData(input: QuoteInput) {
  return { ...input, extras: input.extras.length > 0 ? (input.extras as Prisma.InputJsonValue) : Prisma.DbNull };
}

export async function createRentalQuote(input: QuoteInput, createdById: string, createdByName: string) {
  return prisma.rentalQuote.create({
    data: { ...quoteData(input), createdById, createdByName },
  });
}

/** Solo quien creó el presupuesto o un admin puede editarlo/borrarlo — mismo
 *  criterio que `assertCanEditTask` en src/app/(app)/tasks/actions.ts. */
async function assertCanEditQuote(quoteId: string, user: { id: string; role: UserRole }) {
  const quote = await prisma.rentalQuote.findUniqueOrThrow({ where: { id: quoteId } });
  if (quote.createdById !== user.id && !hasAdminAccess(user.role)) {
    throw new Error("Solo quien creó el presupuesto o un admin puede editarlo.");
  }
}

export async function updateRentalQuote(
  id: string,
  input: QuoteInput,
  user: { id: string; role: UserRole },
) {
  await assertCanEditQuote(id, user);
  return prisma.rentalQuote.update({ where: { id }, data: quoteData(input) });
}

/** Borrar un presupuesto es más laxo que editarlo (decisión del dueño):
 *  cualquier usuario puede eliminarlo, no solo quien lo creó o un admin. */
export async function deleteRentalQuote(id: string) {
  await prisma.rentalQuote.delete({ where: { id } });
}

export type ConversationPickerOption = {
  id: string;
  phoneE164: string;
  customerName: string | null;
  label: string;
};

const MAX_CONVERSATION_OPTIONS = 200;

/** Últimas conversaciones de WhatsApp, para el buscador de "vincular
 *  conversación" del alta de presupuesto — análoga a `getRentalPickerOptions`
 *  (src/lib/cash.ts), en la dirección opuesta a `findRelatedRentals`
 *  (src/lib/whatsapp/conversations.ts, que busca reserva→conversación). */
export async function listConversationPickerOptions(): Promise<ConversationPickerOption[]> {
  const conversations = await prisma.whatsAppConversation.findMany({
    orderBy: { lastMessageAt: "desc" },
    take: MAX_CONVERSATION_OPTIONS,
    select: { id: true, phoneE164: true, customer: { select: { name: true } } },
  });
  return conversations.map((c) => {
    const customerName = c.customer?.name?.trim() || null;
    return {
      id: c.id,
      phoneE164: c.phoneE164,
      customerName,
      label: customerName ? `${customerName} — ${c.phoneE164}` : c.phoneE164,
    };
  });
}
