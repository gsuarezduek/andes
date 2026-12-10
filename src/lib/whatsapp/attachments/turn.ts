/**
 * Cómo se cuenta un mensaje del cliente con adjunto en la charla que ve la IA
 * (bot, borrador y clasificación, v175). Puro: lo comparten producción, el
 * simulador ("Probar") y los tests.
 */
import {
  attachmentTurnText,
  baseMime,
  isAnalyzableMime,
  isReceipt,
  storedAnalysis,
  PDF_TYPE,
} from "@/lib/whatsapp/attachments/analysis";
import { receiptReplyText } from "@/lib/whatsapp/attachments/receipt";
import { findMatch } from "@/lib/whatsapp/bot/security";

export type TurnMedia = { kind: string; mimeType: string; fileName?: string | null; analysis?: unknown };

/** "una foto", "un PDF", "un audio"… */
export function mediaKindLabel(media: Pick<TurnMedia, "kind" | "mimeType" | "fileName">): string {
  if (media.kind === "image") return "una foto";
  if (media.kind === "audio") return "un audio";
  if (media.kind === "video") return "un video";
  if (media.kind === "sticker") return "un sticker";
  if (baseMime(media.mimeType) === PDF_TYPE) return `un PDF${media.fileName ? ` ("${media.fileName}")` : ""}`;
  return `un archivo${media.fileName ? ` ("${media.fileName}")` : ""}`;
}

/**
 * El adjunto como texto. Fotos y PDF: lo que leyó la IA. Audios, videos y
 * otros archivos: que no se pueden abrir, para que el bot pida otra forma.
 * `suggestReply`: el comprobante todavía no se contestó, va la respuesta
 * sugerida (ver `receiptReplyText`).
 */
export function mediaTurnText(media: TurnMedia, opts: { suggestReply: boolean; now: Date }): string {
  const label = mediaKindLabel(media);
  if (media.kind === "sticker") return "[sticker]";
  if (media.kind === "audio") return `[El cliente mandó ${label}: no podés escucharlo. Pedile que lo escriba.]`;
  if (media.kind === "video") return `[El cliente mandó ${label}: no podés verlo. Pedile una foto o que lo escriba.]`;
  if (!isAnalyzableMime(media.mimeType)) {
    return `[El cliente mandó ${label}: no podés abrir ese tipo de archivo. Pedile una foto o un PDF.]`;
  }
  const analysis = storedAnalysis(media.analysis);
  const text = attachmentTurnText(label, analysis);
  if (!opts.suggestReply || !isReceipt(analysis)) return text;
  return `${text}\n[Respuesta sugerida para el comprobante: «${receiptReplyText(analysis.receipt, analysis.check, opts.now)}»]`;
}

/** Mensaje del cliente completo: el adjunto (si hay) y lo que escribió. */
export function clientTurnText(
  m: { body: string | null; media?: TurnMedia | null },
  opts: { suggestReply: boolean; now: Date },
): string {
  const parts = [m.media ? mediaTurnText(m.media, opts) : null, m.body?.trim() || null].filter(Boolean);
  return parts.length > 0 ? parts.join("\n") : "[el cliente mandó un mensaje vacío]";
}

/** Un texto que acompaña al comprobante sin pedir nada: "ahí va", "te paso el comprobante". */
const RECEIPT_ASIDE_MAX = 160;

/**
 * Respuesta directa, sin pasar por el modelo, cuando lo que el cliente mandó
 * desde nuestro último mensaje es un solo comprobante leído (y a lo sumo un
 * texto corto que no pregunta nada ni toca un tema de derivación). Es el texto
 * aprobado (`receiptReplyText`): así no depende de que el modelo lo copie, ni
 * de que se asuste con lo que trae el comprobante (v179). null = que conteste
 * el modelo, con la respuesta sugerida en la charla.
 */
export function directReceiptReply(
  pending: { body: string | null; media?: TurnMedia | null }[],
  opts: { escalationWords: string[]; now: Date },
): string | null {
  const withMedia = pending.filter((m) => m.media);
  if (withMedia.length !== 1) return null;
  const analysis = storedAnalysis(withMedia[0].media!.analysis);
  if (!isReceipt(analysis)) return null;
  for (const m of pending) {
    const text = m.body?.trim() ?? "";
    if (text.length > RECEIPT_ASIDE_MAX || text.includes("?") || findMatch(text, opts.escalationWords)) return null;
  }
  return receiptReplyText(analysis.receipt, analysis.check, opts.now);
}
