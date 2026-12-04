import "server-only";
import { Prisma, type WhatsAppInquiry, type WhatsAppLostReason } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { phoneDigitForms } from "@/lib/whatsapp/phone";
import { fillInquiry, mergeInquiry, type InquiryData } from "@/lib/whatsapp/classification-parse";

export const OPEN_INQUIRY = { wonAt: null, lostAt: null } as const;

export function inquiryData(row: WhatsAppInquiry): InquiryData {
  return {
    startDate: row.startDate ? dateToKey(row.startDate) : null,
    endDate: row.endDate ? dateToKey(row.endDate) : null,
    pickupTime: row.pickupTime,
    returnTime: row.returnTime,
    pickupPlace: row.pickupPlace,
    returnPlace: row.returnPlace,
    passengers: row.passengers,
    carCategory: row.carCategory,
    extras: row.extras,
  };
}

const toRow = (d: InquiryData) => ({
  ...d,
  startDate: d.startDate ? keyToDate(d.startDate) : null,
  endDate: d.endDate ? keyToDate(d.endDate) : null,
});

/**
 * Actualiza la consulta abierta del chat; si no hay, la abre solo con
 * `openIfMissing`. El índice único parcial evita dos abiertas si el cliente
 * manda varios mensajes juntos: la segunda alta falla y no hace nada.
 */
export async function saveInquiry(
  conversationId: string,
  data: InquiryData | null,
  options: { openIfMissing: boolean; openedAt?: Date },
): Promise<void> {
  const open = await prisma.whatsAppInquiry.findFirst({ where: { conversationId, ...OPEN_INQUIRY } });
  if (open) {
    if (data) {
      const merged = (open.editedAt ? fillInquiry : mergeInquiry)(inquiryData(open), data);
      await prisma.whatsAppInquiry.update({ where: { id: open.id }, data: toRow(merged) });
    }
    return;
  }
  if (!options.openIfMissing) return;
  try {
    await prisma.whatsAppInquiry.create({
      data: { conversationId, openedAt: options.openedAt, ...(data ? toRow(data) : {}) },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
  }
}

/** Corrección de una persona: reemplaza los datos tal cual y la IA deja de pisarlos. */
export async function editInquiry(id: string, data: InquiryData): Promise<void> {
  await prisma.whatsAppInquiry.update({ where: { id }, data: { ...toRow(data), editedAt: new Date() } });
}

/**
 * Cierra como ganada cada consulta abierta cuyo cliente ya tiene una reserva
 * confirmada creada después de consultar (vinculada al chat o con su teléfono).
 * Una reserva anterior a la consulta no cuenta. La corren el cron, el alta de
 * un alquiler y el vínculo a mano; sin `conversationId`, revisa todas.
 */
export async function closeWonInquiries(conversationId?: string): Promise<number> {
  const open = await prisma.whatsAppInquiry.findMany({
    where: { ...OPEN_INQUIRY, ...(conversationId ? { conversationId } : {}) },
    select: { id: true, openedAt: true, conversation: { select: { phoneE164: true, rentalId: true } } },
  });
  if (open.length === 0) return 0;
  const oldest = new Date(Math.min(...open.map((i) => i.openedAt.getTime())));
  const rentals = await prisma.rental.findMany({
    where: {
      createdAt: { gte: oldest },
      bookingConfirmed: true,
      status: { in: ["reserved", "active", "finished"] },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true, clientPhone: true },
  });
  const typed = rentals.map((r) => ({ ...r, digits: r.clientPhone?.replace(/\D/g, "") || null }));
  let closed = 0;
  for (const inquiry of open) {
    const { phoneE164, rentalId } = inquiry.conversation;
    const forms = phoneDigitForms(phoneE164);
    const rental = typed.find(
      (r) => r.createdAt >= inquiry.openedAt && (r.id === rentalId || (r.digits && forms.includes(r.digits))),
    );
    if (!rental) continue;
    const { count } = await prisma.whatsAppInquiry.updateMany({
      where: { id: inquiry.id, ...OPEN_INQUIRY },
      data: { wonAt: rental.createdAt, rentalId: rental.id },
    });
    closed += count;
  }
  return closed;
}

/** Marca como perdidas las consultas abiertas de estos chats y los saca de "Hacer seguimiento". */
export async function loseInquiries(
  conversationIds: string[],
  reason: WhatsAppLostReason,
  note: string | null,
  byName: string,
): Promise<number> {
  const inChats = { in: conversationIds };
  const [{ count }] = await prisma.$transaction([
    prisma.whatsAppInquiry.updateMany({
      where: { conversationId: inChats, ...OPEN_INQUIRY },
      data: { lostAt: new Date(), lostReason: reason, lostNote: note, lostByName: byName },
    }),
    prisma.whatsAppConversation.updateMany({
      where: { id: inChats },
      data: { followUpAt: null, pendingConfirmationAt: null },
    }),
  ]);
  return count;
}

/** Vuelve a abrir una consulta cerrada. `false` si el chat ya tiene otra abierta. */
export async function reopenInquiry(id: string): Promise<boolean> {
  try {
    await prisma.whatsAppInquiry.update({
      where: { id },
      data: { wonAt: null, rentalId: null, lostAt: null, lostReason: null, lostNote: null, lostByName: null },
    });
    return true;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    throw err;
  }
}
