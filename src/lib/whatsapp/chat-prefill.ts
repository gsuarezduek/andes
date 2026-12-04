import "server-only";
import { prisma } from "@/lib/prisma";
import { OPEN_INQUIRY, inquiryData } from "@/lib/whatsapp/inquiries";
import type { InquiryData } from "@/lib/whatsapp/classification-parse";

const EMPTY: InquiryData = {
  startDate: null,
  endDate: null,
  pickupTime: null,
  returnTime: null,
  pickupPlace: null,
  returnPlace: null,
  passengers: null,
  carCategory: null,
  extras: [],
};

/**
 * Datos de un chat para precargar un presupuesto o un alquiler. En la URL viaja
 * solo el id del chat: nombre, teléfono y pedido se leen acá.
 */
export async function getChatPrefill(conversationId: string | undefined) {
  if (!conversationId) return null;
  const c = await prisma.whatsAppConversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      phoneE164: true,
      customer: { select: { name: true, email: true } },
      inquiries: { where: OPEN_INQUIRY, take: 1 },
    },
  });
  if (!c) return null;
  return {
    conversationId: c.id,
    phone: c.phoneE164,
    name: c.customer?.name?.trim() || null,
    email: c.customer?.email ?? null,
    inquiry: c.inquiries[0] ? inquiryData(c.inquiries[0]) : EMPTY,
  };
}
