import { phoneDigitForms } from "@/lib/whatsapp/phone";

/**
 * Cruce entre consultas de WhatsApp y reservas, sin base (lo usa
 * `inquiries.ts`). Una consulta "termina en reserva" si dentro de los
 * `WON_WINDOW_DAYS` siguientes aparece una reserva confirmada vinculada al
 * chat a mano o con el mismo teléfono (normalizado con `phoneDigitForms`).
 */

const DAY_MS = 86_400_000;
export const WON_WINDOW_DAYS = 30;
const WINDOW_MS = WON_WINDOW_DAYS * DAY_MS;

export type MatchRental = { id: string; createdAt: Date; bookingCreatedAt: Date | null; clientPhone: string | null };

/**
 * Cuándo se hizo la reserva: la de VikRentCar trae su fecha de carga; la
 * importada llega a Andes hasta 15 min después (el sync), así que su
 * `createdAt` haría parecer posterior a un chat lo que se reservó antes.
 */
export const reservedAt = (r: Pick<MatchRental, "createdAt" | "bookingCreatedAt">) => r.bookingCreatedAt ?? r.createdAt;

const digitsOf = (phone: string | null) => phone?.replace(/\D/g, "") || null;

/** Reserva de este chat (vínculo a mano o mismo teléfono) hecha en la ventana posterior a `openedAt`. */
export function findWinningRental<R extends MatchRental>(
  inquiry: { openedAt: Date; phoneE164: string; rentalId: string | null },
  rentals: R[],
): R | undefined {
  const forms = phoneDigitForms(inquiry.phoneE164);
  const from = inquiry.openedAt.getTime();
  return rentals
    .filter((r) => {
      const at = reservedAt(r).getTime();
      if (at < from || at > from + WINDOW_MS) return false;
      const digits = digitsOf(r.clientPhone);
      return r.id === inquiry.rentalId || (digits !== null && forms.includes(digits));
    })
    .sort((a, b) => reservedAt(a).getTime() - reservedAt(b).getTime())[0];
}

export type MatchConversation = { id: string; phoneE164: string; rentalId: string | null };

/**
 * Consultas que faltan: chats en los que el cliente escribió en la ventana
 * previa a una reserva suya, sin una consulta que la cubra. Pasa con los
 * chats que la IA etiquetó por primera vez después de reservar (los ve como
 * «Reserva» y no abre la consulta), como los de antes de existir la
 * clasificación. Devuelve la consulta ya ganada que hay que crear, una por
 * reserva y por chat, abierta en el primer mensaje del cliente de la ventana.
 */
export function planMissingWonInquiries(input: {
  rentals: MatchRental[];
  conversations: MatchConversation[];
  /** Mensajes del cliente de esos chats, en orden cronológico. */
  inbound: { conversationId: string; createdAt: Date }[];
  /** Consultas que ya existen en esos chats. */
  inquiries: { conversationId: string; openedAt: Date }[];
  /** No se abre nada antes de esto (no había clasificación). */
  since: Date;
}): { conversationId: string; openedAt: Date; wonAt: Date; rentalId: string }[] {
  const byDigits = new Map<string, MatchConversation[]>();
  const byRental = new Map<string, MatchConversation>();
  for (const c of input.conversations) {
    if (c.rentalId) byRental.set(c.rentalId, c);
    for (const form of phoneDigitForms(c.phoneE164)) {
      const list = byDigits.get(form) ?? [];
      list.push(c);
      byDigits.set(form, list);
    }
  }
  const inboundOf = groupBy(input.inbound);
  const inquiriesOf = groupBy(input.inquiries.map((i) => ({ conversationId: i.conversationId, createdAt: i.openedAt })));
  const taken = new Set<string>();
  const plan: { conversationId: string; openedAt: Date; wonAt: Date; rentalId: string }[] = [];

  const ordered = [...input.rentals].sort((a, b) => reservedAt(a).getTime() - reservedAt(b).getTime());
  for (const rental of ordered) {
    const wonAt = reservedAt(rental);
    const windowStart = Math.max(wonAt.getTime() - WINDOW_MS, input.since.getTime());
    const digits = digitsOf(rental.clientPhone);
    const linked = byRental.get(rental.id);
    const candidates = [...(linked ? [linked] : []), ...((digits && byDigits.get(digits)) || [])];
    for (const c of candidates) {
      const first = inboundOf
        .get(c.id)
        ?.find((m) => m.createdAt.getTime() >= windowStart && m.createdAt.getTime() <= wonAt.getTime());
      if (!first) continue;
      // Ya hay una consulta de esa charla (abierta, ganada o perdida a mano): no se duplica.
      const covered = inquiriesOf
        .get(c.id)
        ?.some((i) => i.createdAt.getTime() >= wonAt.getTime() - WINDOW_MS && i.createdAt.getTime() <= wonAt.getTime());
      const key = `${c.id}:${first.createdAt.getTime()}`;
      if (covered || taken.has(key)) break;
      taken.add(key);
      plan.push({ conversationId: c.id, openedAt: first.createdAt, wonAt, rentalId: rental.id });
      break;
    }
  }
  return plan;
}

function groupBy<T extends { conversationId: string; createdAt: Date }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.conversationId) ?? [];
    list.push(row);
    map.set(row.conversationId, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return map;
}
