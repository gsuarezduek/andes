import "server-only";
import { prisma } from "@/lib/prisma";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { buildWhatsAppMetrics, lastDays, NEW_CONTACT_HOURS, type SourceKey } from "@/lib/whatsapp/metrics";

/** Métricas del inbox de los últimos `dayCount` días, hoy incluido. */
export async function getWhatsAppMetrics(dayCount: number, source: SourceKey | null, now = new Date()) {
  const days = lastDays(dayCount, now);
  const from = mendozaWallTimeToUtc(`${days[0]}T00:00`);
  const [messages, inquiries, config] = await Promise.all([
    prisma.whatsAppMessage.findMany({
      where: { createdAt: { gte: new Date(from.getTime() - NEW_CONTACT_HOURS * 3_600_000) } },
      orderBy: { createdAt: "asc" },
      select: { conversationId: true, direction: true, createdAt: true, sentByBot: true },
    }),
    prisma.whatsAppInquiry.findMany({
      where: { openedAt: { gte: from } },
      select: { conversationId: true, wonAt: true, lostAt: true, lostReason: true },
    }),
    prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} }),
  ]);
  const ids = [...new Set([...messages, ...inquiries].map((r) => r.conversationId))];
  const conversations = await prisma.whatsAppConversation.findMany({
    where: { id: { in: ids } },
    select: { id: true, source: true, category: true },
  });
  return buildWhatsAppMetrics({ days, from, messages, conversations, inquiries, hours: config }, source);
}
