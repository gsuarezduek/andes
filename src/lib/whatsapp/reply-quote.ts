/**
 * v240: la cita de un mensaje respondido ("Responder" de WhatsApp), como se
 * muestra arriba de la respuesta y arriba del cuadro de texto. Puro: lo usan
 * el hilo (cliente), el bot y los tests.
 */
import { mediaLabel } from "@/lib/whatsapp/message-preview";

export type QuotableMessage = {
  direction: "in" | "out";
  body: string | null;
  sentByName?: string | null;
  sentByBot?: boolean;
  sentViaApp?: boolean;
  viaTemplate?: boolean;
  templateName?: string | null;
  media?: { kind: string; mimeType: string } | null;
};

const QUOTE_MAX = 160;

/** Quién escribió el mensaje citado, como en el pie de cada mensaje. */
export function quoteAuthor(m: QuotableMessage): string {
  if (m.direction === "in") return "Cliente";
  if (m.sentByBot) return "🤖 Bot";
  if (m.sentViaApp) return "📱 WhatsApp";
  return m.sentByName || "Nosotros";
}

/** Una línea con lo que decía: adjunto + texto, recortado. */
export function quoteText(m: QuotableMessage, max: number = QUOTE_MAX): string {
  const text = m.body?.replace(/\s+/g, " ").trim() ?? "";
  const parts = [m.media ? mediaLabel(m.media) : null, text || null].filter(Boolean) as string[];
  const line = parts.length > 0 ? parts.join(" · ") : m.viaTemplate ? `Plantilla: ${m.templateName ?? ""}`.trim() : "Mensaje";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
