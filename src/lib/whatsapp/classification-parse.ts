import type { WhatsAppCategory, WhatsAppSource } from "@prisma/client";
import { parseAiCategory, SOURCES } from "@/lib/whatsapp/categories";
import { mediaLabel } from "@/lib/whatsapp/message-preview";
import { formatDateTime } from "@/lib/datetime";
import { isDateKey } from "@/lib/rooms/dates";
import { storedAnalysis } from "@/lib/whatsapp/attachments/analysis";

/**
 * Parte pura de la clasificación con IA: armar el texto que ve el modelo y
 * validar lo que devuelve. Nada de lo que conteste se usa sin pasar por acá.
 */

export type InquiryData = {
  startDate: string | null; // "YYYY-MM-DD"
  endDate: string | null;
  pickupTime: string | null; // "HH:mm"
  returnTime: string | null;
  pickupPlace: string | null;
  returnPlace: string | null;
  passengers: number | null;
  carCategory: string | null;
  extras: string[];
};

export type Classification = {
  /** Null = todavía no se entiende de qué trata ("Hola"). */
  category: WhatsAppCategory | null;
  /** Lo último del cliente es solo cortesía ("gracias", "ok"). */
  courtesyOnly: boolean;
  inquiry: InquiryData;
  source: WhatsAppSource | null;
};

const text = (v: unknown, max = 80): string | null => {
  if (typeof v !== "string") return null;
  const clean = v.replace(/\s+/g, " ").trim().slice(0, max);
  return clean || null;
};

const time = (v: unknown): string | null =>
  typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;

/** Solo valores bien formados. Una fecha anterior a `minKey` se descarta. */
export function cleanInquiry(raw: unknown, minKey = ""): InquiryData {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const startDate = isDateKey(input.startDate) && input.startDate >= minKey ? input.startDate : null;
  const endDate = isDateKey(input.endDate) && input.endDate >= (startDate ?? minKey) ? input.endDate : null;
  const passengers = Number(input.passengers);
  const extras = Array.isArray(input.extras) ? input.extras : [];
  return {
    startDate,
    endDate,
    pickupTime: time(input.pickupTime),
    returnTime: time(input.returnTime),
    pickupPlace: text(input.pickupPlace),
    returnPlace: text(input.returnPlace),
    passengers: Number.isInteger(passengers) && passengers >= 1 && passengers <= 20 ? passengers : null,
    carCategory: text(input.carCategory),
    extras: [...new Set(extras.map((e) => text(e, 40)).filter((e): e is string => e !== null))].slice(0, 10),
  };
}

/** `todayKey` = hoy en Mendoza: una fecha pasada es un año mal interpretado, se descarta. */
export function parseClassification(raw: unknown, todayKey: string): Classification {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    category: parseAiCategory(input.category),
    courtesyOnly: input.courtesyOnly === true,
    // "Cliente repetido" no lo elige la IA: sale de las reservas anteriores (classify.ts).
    source: SOURCES.find((s) => s.value === input.source && s.value !== "repeat_customer")?.value ?? null,
    inquiry: cleanInquiry(input, todayKey),
  };
}

/** Lo que pidió el cliente además del auto y las fechas, en una línea para el equipo. */
export function inquiryNote(d: InquiryData): string | null {
  const parts = [
    d.carCategory ? `auto: ${d.carCategory}` : null,
    d.passengers ? `${d.passengers} persona${d.passengers === 1 ? "" : "s"}` : null,
    d.pickupPlace ? `retiro en ${d.pickupPlace}` : null,
    d.returnPlace ? `devolución en ${d.returnPlace}` : null,
    d.extras.length > 0 ? `extras: ${d.extras.join(", ")}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Pedido por WhatsApp: ${parts.join(" · ")}` : null;
}

/**
 * Datos nuevos sobre los que ya tenía la consulta: lo que el modelo no encontró
 * no borra nada (solo ve los últimos mensajes). Las fechas van de a par, para no
 * mezclar el retiro viejo con una devolución nueva.
 */
export function mergeInquiry(prev: InquiryData, next: InquiryData): InquiryData {
  const dates = next.startDate
    ? {
        startDate: next.startDate,
        endDate: next.endDate ?? (prev.endDate && prev.endDate >= next.startDate ? prev.endDate : null),
      }
    : {
        startDate: prev.startDate && next.endDate && next.endDate < prev.startDate ? null : prev.startDate,
        endDate: next.endDate ?? prev.endDate,
      };
  return {
    ...dates,
    pickupTime: next.pickupTime ?? prev.pickupTime,
    returnTime: next.returnTime ?? prev.returnTime,
    pickupPlace: next.pickupPlace ?? prev.pickupPlace,
    returnPlace: next.returnPlace ?? prev.returnPlace,
    passengers: next.passengers ?? prev.passengers,
    carCategory: next.carCategory ?? prev.carCategory,
    extras: next.extras.length > 0 ? next.extras : prev.extras,
  };
}

/** Datos que corrigió una persona: lo nuevo solo completa lo que está vacío. */
export function fillInquiry(prev: InquiryData, next: InquiryData): InquiryData {
  return mergeInquiry(next, prev);
}

export type TranscriptMessage = {
  direction: "in" | "out";
  body: string | null;
  createdAt: Date;
  viaTemplate?: boolean;
  media: { kind: string; mimeType: string; fileName?: string | null; analysis?: unknown } | null;
};

const MAX_BODY = 1500;

/** La charla en texto plano, del mensaje más viejo al más nuevo. */
export function buildTranscript(messages: TranscriptMessage[]): string {
  return messages
    .map((m) => {
      const who = m.direction === "in" ? "CLIENTE" : "NOSOTROS";
      const read = storedAnalysis(m.media?.analysis);
      const detail = read?.readable && read.description ? `: ${read.description.slice(0, 200)}` : "";
      const media = m.media ? `[${mediaLabel(m.media)}${m.media.fileName ? ` "${m.media.fileName}"` : ""}${detail}] ` : "";
      const body = m.body ? m.body.slice(0, MAX_BODY) : m.media ? "" : m.viaTemplate ? "[plantilla]" : "[adjunto]";
      return `${who} (${formatDateTime(m.createdAt)}): ${media}${body}`.trim();
    })
    .join("\n");
}

/**
 * ¿Se puede marcar como leído solo? El modelo dijo "cortesía", pero además
 * tiene que haber una respuesta nuestra antes, y esa respuesta no puede ser una
 * pregunta: un "ok" a "¿te lo reservo?" es una aceptación.
 */
export function isClosingCourtesy(input: {
  courtesyOnly: boolean;
  lastOutboundBody: string | null;
  hasOpenState: boolean;
}): boolean {
  if (!input.courtesyOnly || input.hasOpenState) return false;
  return Boolean(input.lastOutboundBody) && !/[?¿]/.test(input.lastOutboundBody!);
}
