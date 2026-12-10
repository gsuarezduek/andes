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
