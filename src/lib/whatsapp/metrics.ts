import type { WhatsAppCategory, WhatsAppLostReason, WhatsAppSource } from "@prisma/client";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { average, median } from "@/lib/reports-metrics";
import { LOST_REASONS, SOURCES } from "@/lib/whatsapp/categories";
import { businessMinutesBetween, formatMinutes, type SlaConfig } from "@/lib/whatsapp/triage";

/**
 * Métricas de WhatsApp: una sola definición para /whatsapp/metricas, la
 * sección WhatsApp de Reportes y el informe mensual. Puro: las consultas a la
 * base están en `metrics-queries.ts`. Las definiciones que se muestran en
 * pantalla están en `METRIC_DEFINITIONS`: si cambia un cálculo, cambia su texto.
 */

const DAY_MS = 86_400_000;
/** Un mensaje del cliente después de tantas horas de silencio empieza un contacto nuevo. */
export const NEW_CONTACT_HOURS = 24;

/**
 * Desde cuándo hay consultas de alquiler etiquetadas por la IA: la
 * clasificación (v148) se desplegó el 4/12/2026 y etiquetó los chats con
 * mensajes de los 30 días anteriores. Antes no hay datos para "consultas" ni
 * "conversión" (los meses previos se muestran "sin datos", no en 0%). Si algún
 * día se etiqueta el historial más viejo, mover esta fecha.
 */
export const INQUIRIES_TRACKED_SINCE = mendozaWallTimeToUtc("2026-11-04T00:00");

/** No son clientes: no cuentan como chats ni como consultas. */
const NOT_A_CUSTOMER: ReadonlySet<WhatsAppCategory> = new Set(["job", "vendor", "team"]);

/** Canal de origen; null en la base = directo. */
export type SourceKey = WhatsAppSource | "direct";
export const SOURCE_KEYS: { value: SourceKey; label: string }[] = [...SOURCES, { value: "direct", label: "Directo" }];

export type MetricsMessage = { conversationId: string; direction: "in" | "out"; createdAt: Date; sentByBot: boolean };
export type MetricsConversation = {
  id: string;
  source: WhatsAppSource | null;
  category: WhatsAppCategory | null;
  /** Lo último del cliente fue solo un "gracias" (antes, el tema "Cortesía"): no espera respuesta. */
  courtesyOnly?: boolean;
  /** "Marcar como leído" a mano: no hacía falta contestar. */
  handledAt: Date | null;
};
export type MetricsInquiry = {
  conversationId: string;
  openedAt: Date;
  wonAt: Date | null;
  lostAt: Date | null;
  lostReason: WhatsAppLostReason | null;
};

export type Contact = {
  conversationId: string;
  /** Primer mensaje del cliente del contacto. */
  at: Date;
  /** Último mensaje del cliente antes de la primera respuesta. */
  lastInboundAt: Date;
  /** Primera respuesta (bot o persona), en minutos de horario de atención. */
  minutes: number | null;
  firstByBot: boolean;
  /** Primera respuesta de una persona (desde Andes o desde la app). */
  personMinutes: number | null;
};

/**
 * Contactos y su primera respuesta, en minutos de horario de atención.
 * `messages` en orden cronológico y desde `NEW_CONTACT_HOURS` antes de `start`,
 * para saber si un mensaje del primer día venía de una charla en curso. Solo
 * se devuelven los contactos que empiezan en [start, end).
 */
export function firstResponses(messages: MetricsMessage[], start: Date, end: Date, hours: SlaConfig): Contact[] {
  const contacts: Contact[] = [];
  const current = new Map<string, { last: number; contact: Contact | null }>();
  const elapsed = (a: Date, b: Date) => businessMinutesBetween(a, b, hours.businessOpenHour, hours.businessCloseHour);
  for (const m of messages) {
    const chat = current.get(m.conversationId) ?? { last: -Infinity, contact: null };
    if (m.direction === "in") {
      if (m.createdAt.getTime() - chat.last >= NEW_CONTACT_HOURS * 3_600_000) {
        chat.contact = {
          conversationId: m.conversationId,
          at: m.createdAt,
          lastInboundAt: m.createdAt,
          minutes: null,
          firstByBot: false,
          personMinutes: null,
        };
        if (m.createdAt >= start && m.createdAt < end) contacts.push(chat.contact);
      } else if (chat.contact && chat.contact.minutes === null) {
        chat.contact.lastInboundAt = m.createdAt;
      }
    } else if (chat.contact) {
      if (chat.contact.minutes === null) {
        chat.contact.minutes = elapsed(chat.contact.at, m.createdAt);
        chat.contact.firstByBot = m.sentByBot;
      }
      if (!m.sentByBot) chat.contact.personMinutes ??= elapsed(chat.contact.at, m.createdAt);
    }
    chat.last = m.createdAt.getTime();
    current.set(m.conversationId, chat);
  }
  return contacts;
}

export type DurationSummary = { count: number; median: number | null; average: number | null };

function durations(values: (number | null)[]): DurationSummary {
  const known = values.filter((v): v is number => v !== null);
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  return { count: known.length, median: round(median(known)), average: round(average(known)) };
}

/** Días "YYYY-MM-DD" (Mendoza) que terminan hoy. */
export function lastDays(count: number, now: Date): string[] {
  const noon = mendozaWallTimeToUtc(`${formatDateInput(now)}T12:00`).getTime();
  return Array.from({ length: count }, (_, i) => formatDateInput(new Date(noon - (count - 1 - i) * DAY_MS)));
}

/** Días "YYYY-MM-DD" (Mendoza) entre dos instantes, el último incluido si `end` cae adentro. */
export function daysBetween(start: Date, end: Date): string[] {
  const days: string[] = [];
  let noon = mendozaWallTimeToUtc(`${formatDateInput(start)}T12:00`).getTime();
  const last = formatDateInput(new Date(end.getTime() - 1));
  for (;;) {
    const key = formatDateInput(new Date(noon));
    days.push(key);
    if (key >= last) return days;
    noon += DAY_MS;
  }
}

const monthOf = (d: Date) => formatDateInput(d).slice(0, 7);

/** "YYYY-MM" siguiente, con cambio de año. */
function nextMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export type MetricsInput = {
  /** Período de los totales, por canal, por día y motivos de pérdida: [start, end). */
  start: Date;
  end: Date;
  days: string[];
  /** Meses del gráfico mensual ("YYYY-MM"); pueden ir más atrás que el período. */
  months: string[];
  /** Desde el inicio del primer mes (o del período, si es anterior) menos `NEW_CONTACT_HOURS`, hasta `end`. */
  messages: MetricsMessage[];
  conversations: MetricsConversation[];
  /** Abiertas desde el inicio del primer mes (o del período) hasta `end`. */
  inquiries: MetricsInquiry[];
  hours: SlaConfig;
  trackedSince?: Date;
};

export function buildWhatsAppMetrics(input: MetricsInput, source: SourceKey | null) {
  const trackedSince = input.trackedSince ?? INQUIRIES_TRACKED_SINCE;
  const byId = new Map(input.conversations.map((c) => [c.id, c]));
  const sourceOf = (id: string): SourceKey => byId.get(id)?.source ?? "direct";
  const isCustomer = (id: string) => {
    const category = byId.get(id)?.category;
    return !category || !NOT_A_CUSTOMER.has(category);
  };
  const inPeriod = (d: Date) => d >= input.start && d < input.end;

  // Tampoco esperan una respuesta los "gracias" sueltos.
  const contacts = firstResponses(input.messages, input.start, input.end, input.hours).filter((c) => {
    const conversation = byId.get(c.conversationId);
    if (conversation?.courtesyOnly) return false;
    return !conversation?.category || !NOT_A_CUSTOMER.has(conversation.category);
  });
  const isUnanswered = (c: Contact) => {
    if (c.minutes !== null) return false;
    const handledAt = byId.get(c.conversationId)?.handledAt;
    return !handledAt || handledAt < c.lastInboundAt;
  };
  const inbound = input.messages.filter((m) => m.direction === "in" && isCustomer(m.conversationId));
  const inquiries = input.inquiries.filter((i) => i.openedAt >= trackedSince && isCustomer(i.conversationId));

  const summarize = (key: SourceKey | null) => {
    const matches = (id: string) => key === null || sourceOf(id) === key;
    const own = contacts.filter((c) => matches(c.conversationId));
    const periodInquiries = inquiries.filter((i) => inPeriod(i.openedAt) && matches(i.conversationId));
    const won = periodInquiries.filter((i) => i.wonAt).length;
    const lost = periodInquiries.filter((i) => i.lostAt).length;
    return {
      chats: new Set(inbound.filter((m) => inPeriod(m.createdAt) && matches(m.conversationId)).map((m) => m.conversationId))
        .size,
      contacts: own.length,
      firstResponse: durations(own.map((c) => c.minutes)),
      botResponse: durations(own.map((c) => (c.firstByBot ? c.minutes : null))),
      personResponse: durations(own.map((c) => c.personMinutes)),
      unanswered: own.filter(isUnanswered).length,
      inquiries: periodInquiries.length,
      won,
      lost,
      open: periodInquiries.length - won - lost,
      wonPercent: percent(won, periodInquiries.length),
    };
  };

  const matchesSource = (id: string) => source === null || sourceOf(id) === source;
  const perDay = new Map(input.days.map((d) => [d, new Set<string>()]));
  const perMonth = new Map(input.months.map((m) => [m, { chats: new Set<string>(), inquiries: 0, won: 0 }]));
  for (const m of inbound) {
    if (!matchesSource(m.conversationId)) continue;
    if (inPeriod(m.createdAt)) perDay.get(formatDateInput(m.createdAt))?.add(m.conversationId);
    perMonth.get(monthOf(m.createdAt))?.chats.add(m.conversationId);
  }
  for (const i of inquiries) {
    if (!matchesSource(i.conversationId)) continue;
    const bucket = perMonth.get(monthOf(i.openedAt));
    if (!bucket) continue;
    bucket.inquiries += 1;
    if (i.wonAt) bucket.won += 1;
  }
  const lost = inquiries.filter((i) => i.lostAt && inPeriod(i.openedAt) && matchesSource(i.conversationId));
  const trackedFromMonth = monthOf(trackedSince);

  return {
    total: summarize(source),
    trackedSince,
    /** El período empieza antes de que hubiera consultas etiquetadas: las de antes no cuentan. */
    partiallyTracked: input.start < trackedSince,
    chatsByDay: input.days.map((day) => ({ day, count: perDay.get(day)?.size ?? 0 })),
    byMonth: input.months.map((month) => {
      const b = perMonth.get(month)!;
      // Un mes que termina antes de que existan las consultas no tiene dato (no es 0%).
      const tracked = nextMonth(month) > trackedFromMonth;
      return {
        month,
        chats: b.chats.size,
        inquiries: tracked ? b.inquiries : null,
        won: tracked ? b.won : null,
        wonPercent: tracked ? percent(b.won, b.inquiries) : null,
      };
    }),
    lostReasons: LOST_REASONS.map((r) => ({
      label: r.label,
      count: lost.filter((i) => (i.lostReason ?? "other") === r.value).length,
    }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
    bySource: SOURCE_KEYS.map((s) => ({ ...s, ...summarize(s.value) })).filter((s) => s.chats > 0 || s.inquiries > 0),
  };
}

export type WhatsAppMetrics = ReturnType<typeof buildWhatsAppMetrics>;
export type WhatsAppMonthMetrics = WhatsAppMetrics["byMonth"][number];

export const minutesOrDash = (m: number | null) => (m === null ? "—" : formatMinutes(m));
export const percentOrDash = (p: number | null) =>
  p === null ? "—" : `${p.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;

/** "2026-11-04" → "4/11/2026". */
export const formatDayKey = (key: string) => key.split("-").reverse().map((p, i) => (i < 2 ? String(Number(p)) : p)).join("/");

/** Qué mide cada número, tal cual se muestra en las dos pantallas. */
export const METRIC_DEFINITIONS: { term: string; text: string }[] = [
  { term: "Chats", text: "clientes distintos que escribieron en el período (sin postulaciones ni proveedores)." },
  {
    term: "Consultas de alquiler",
    text: `chats con tema «Consulta» según la IA, sin postulaciones, proveedores ni cortesías. Incluye los que terminaron en reserva aunque la IA ya los viera como «Reserva». Hay datos desde el ${formatDayKey(formatDateInput(INQUIRIES_TRACKED_SINCE))}.`,
  },
  {
    term: "Conversión",
    text: "consultas con una reserva confirmada en los 30 días siguientes (vinculada al chat o con el mismo teléfono del cliente) ÷ consultas del período.",
  },
  {
    term: "1.ª respuesta",
    text: `desde que el cliente escribe tras ${NEW_CONTACT_HOURS} h de silencio hasta nuestra primera respuesta, solo en horario de atención. Mediana = el caso del medio; el promedio sube con las esperas largas. Bot: contactos que contestó primero el bot. Persona: primera respuesta del equipo.`,
  },
  {
    term: "Sin responder",
    text: "contactos del período sin ninguna respuesta ni «marcar leído» a mano (sin cortesías, postulaciones ni proveedores).",
  },
];
