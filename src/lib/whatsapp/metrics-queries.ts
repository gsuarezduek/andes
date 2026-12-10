import "server-only";
import { prisma } from "@/lib/prisma";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import {
  buildWhatsAppMetrics,
  daysBetween,
  NEW_CONTACT_HOURS,
  type SourceKey,
  type WhatsAppMetrics,
} from "@/lib/whatsapp/metrics";

export type MetricsRange = {
  /** Período de los totales: [start, end). */
  start: Date;
  end: Date;
  /** Meses del gráfico mensual ("YYYY-MM"). Por defecto, los del período. */
  months?: string[];
};

/** Meses "YYYY-MM" que toca el período. */
function monthsOf(days: string[]): string[] {
  return [...new Set(days.map((d) => d.slice(0, 7)))];
}

/**
 * Única fuente de las métricas de WhatsApp: la usan /whatsapp/metricas,
 * Reportes y el informe mensual, así dan los mismos números para el mismo período.
 */
export async function getWhatsAppMetrics(range: MetricsRange, source: SourceKey | null = null): Promise<WhatsAppMetrics> {
  const days = daysBetween(range.start, range.end);
  const months = range.months?.length ? range.months : monthsOf(days);
  const monthsStart = mendozaWallTimeToUtc(`${months[0]}-01T00:00`);
  const from = monthsStart < range.start ? monthsStart : range.start;
  const [messages, inquiries, config] = await Promise.all([
    prisma.whatsAppMessage.findMany({
      where: { createdAt: { gte: new Date(from.getTime() - NEW_CONTACT_HOURS * 3_600_000), lt: range.end } },
      orderBy: { createdAt: "asc" },
      select: { conversationId: true, direction: true, createdAt: true, sentByBot: true },
    }),
    prisma.whatsAppInquiry.findMany({
      where: { openedAt: { gte: from, lt: range.end } },
      select: { conversationId: true, openedAt: true, wonAt: true, lostAt: true, lostReason: true },
    }),
    prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} }),
  ]);
  const ids = [...new Set([...messages, ...inquiries].map((r) => r.conversationId))];
  const conversations = await prisma.whatsAppConversation.findMany({
    where: { id: { in: ids } },
    select: { id: true, source: true, category: true, courtesyOnly: true, handledAt: true },
  });
  return buildWhatsAppMetrics(
    { start: range.start, end: range.end, days, months, messages, conversations, inquiries, hours: config },
    source,
  );
}
