import type { WhatsAppCategory, WhatsAppLostReason, WhatsAppSource } from "@prisma/client";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { LOST_REASONS, SOURCES } from "@/lib/whatsapp/categories";
import { businessMinutesBetween, type SlaConfig } from "@/lib/whatsapp/triage";

/** Métricas del inbox. Puro: las consultas están en `metrics-queries.ts`. */

const DAY_MS = 86_400_000;
/** Un mensaje del cliente después de tantas horas de silencio empieza un contacto nuevo. */
export const NEW_CONTACT_HOURS = 24;

/** Canal de origen; null en la base = directo. */
export type SourceKey = WhatsAppSource | "direct";
export const SOURCE_KEYS: { value: SourceKey; label: string }[] = [...SOURCES, { value: "direct", label: "Directo" }];

export type MetricsMessage = { conversationId: string; direction: "in" | "out"; createdAt: Date; sentByBot: boolean };
export type MetricsConversation = { id: string; source: WhatsAppSource | null; category: WhatsAppCategory | null };
export type MetricsInquiry = {
  conversationId: string;
  wonAt: Date | null;
  lostAt: Date | null;
  lostReason: WhatsAppLostReason | null;
};

/** No son clientes esperando una respuesta. */
const NOT_A_CONTACT: ReadonlySet<WhatsAppCategory> = new Set(["job", "vendor", "courtesy"]);

type Contact = { conversationId: string; at: Date; minutes: number | null; personMinutes: number | null };

/**
 * Primera respuesta de cada contacto, en minutos de horario de atención.
 * `messages` en orden cronológico y desde `NEW_CONTACT_HOURS` antes de `from`,
 * para saber si un mensaje del primer día venía de una charla en curso.
 */
export function firstResponses(messages: MetricsMessage[], from: Date, hours: SlaConfig): Contact[] {
  const contacts: Contact[] = [];
  const current = new Map<string, { last: number; contact: Contact | null }>();
  const elapsed = (a: Date, b: Date) => businessMinutesBetween(a, b, hours.businessOpenHour, hours.businessCloseHour);
  for (const m of messages) {
    const chat = current.get(m.conversationId) ?? { last: -Infinity, contact: null };
    if (m.direction === "in") {
      if (m.createdAt.getTime() - chat.last >= NEW_CONTACT_HOURS * 3_600_000) {
        chat.contact = { conversationId: m.conversationId, at: m.createdAt, minutes: null, personMinutes: null };
        if (m.createdAt >= from) contacts.push(chat.contact);
      }
    } else if (chat.contact) {
      chat.contact.minutes ??= elapsed(chat.contact.at, m.createdAt);
      if (!m.sentByBot) chat.contact.personMinutes ??= elapsed(chat.contact.at, m.createdAt);
    }
    chat.last = m.createdAt.getTime();
    current.set(m.conversationId, chat);
  }
  return contacts;
}

const average = (values: (number | null)[]): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length > 0 ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
};

/** Días "YYYY-MM-DD" (Mendoza) que terminan hoy. */
export function lastDays(count: number, now: Date): string[] {
  const noon = mendozaWallTimeToUtc(`${formatDateInput(now)}T12:00`).getTime();
  return Array.from({ length: count }, (_, i) => formatDateInput(new Date(noon - (count - 1 - i) * DAY_MS)));
}

export function buildWhatsAppMetrics(
  input: {
    days: string[];
    from: Date;
    messages: MetricsMessage[];
    conversations: MetricsConversation[];
    inquiries: MetricsInquiry[];
    hours: SlaConfig;
  },
  source: SourceKey | null,
) {
  const byId = new Map(input.conversations.map((c) => [c.id, c]));
  const sourceOf = (id: string): SourceKey => byId.get(id)?.source ?? "direct";
  const contacts = firstResponses(input.messages, input.from, input.hours).filter((c) => {
    const category = byId.get(c.conversationId)?.category;
    return !category || !NOT_A_CONTACT.has(category);
  });
  const inbound = input.messages.filter((m) => m.direction === "in" && m.createdAt >= input.from);

  const summarize = (key: SourceKey | null) => {
    const matches = (id: string) => key === null || sourceOf(id) === key;
    const inquiries = input.inquiries.filter((i) => matches(i.conversationId));
    const own = contacts.filter((c) => matches(c.conversationId));
    const won = inquiries.filter((i) => i.wonAt).length;
    return {
      chats: new Set(inbound.filter((m) => matches(m.conversationId)).map((m) => m.conversationId)).size,
      firstResponse: average(own.map((c) => c.minutes)),
      firstPersonResponse: average(own.map((c) => c.personMinutes)),
      contacts: own.length,
      unanswered: own.filter((c) => c.minutes === null).length,
      inquiries: inquiries.length,
      won,
      lost: inquiries.filter((i) => i.lostAt).length,
      wonPercent: inquiries.length > 0 ? Math.round((won / inquiries.length) * 100) : null,
    };
  };

  const perDay = new Map(input.days.map((d) => [d, new Set<string>()]));
  for (const m of inbound) {
    if (source === null || sourceOf(m.conversationId) === source) {
      perDay.get(formatDateInput(m.createdAt))?.add(m.conversationId);
    }
  }
  const lost = input.inquiries.filter((i) => i.lostAt && (source === null || sourceOf(i.conversationId) === source));

  return {
    total: summarize(source),
    chatsByDay: input.days.map((day) => ({ day, count: perDay.get(day)!.size })),
    lostReasons: LOST_REASONS.map((r) => ({
      label: r.label,
      count: lost.filter((i) => (i.lostReason ?? "other") === r.value).length,
    }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
    bySource: SOURCE_KEYS.map((s) => ({ ...s, ...summarize(s.value) })).filter((s) => s.chats > 0 || s.inquiries > 0),
  };
}
