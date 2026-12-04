import "server-only";
import { Prisma, type WhatsAppInquiry } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { mergeInquiry, type InquiryData } from "@/lib/whatsapp/classification-parse";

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
    if (data) await prisma.whatsAppInquiry.update({ where: { id: open.id }, data: toRow(mergeInquiry(inquiryData(open), data)) });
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
