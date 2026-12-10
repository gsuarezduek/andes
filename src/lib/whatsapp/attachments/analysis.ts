/**
 * Lo que la IA lee de un adjunto del cliente (foto o PDF, v175) y cómo se
 * cuenta en la charla. Puro, sin `server-only`: lo usan el análisis, el bot,
 * la clasificación, el simulador y los tests.
 */
import { isDateKey } from "@/lib/rooms/dates";
import { formatMoney } from "@/lib/contract";

/** Tipos que se le pasan al modelo. Audios, videos y stickers no. */
export const ANALYZABLE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PDF_TYPE = "application/pdf";
/** Topes antes de mandarle algo al modelo: una foto de WhatsApp pesa menos de 5 MB y un comprobante es una página. */
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
/** Un PDF más largo se recorta a las primeras páginas (un comprobante entra en una). */
export const MAX_PDF_PAGES = 5;

export function baseMime(mime: string | null | undefined): string {
  return (mime ?? "").split(";")[0].trim().toLowerCase();
}

export function isAnalyzableMime(mime: string | null | undefined): boolean {
  const m = baseMime(mime);
  return m === PDF_TYPE || (ANALYZABLE_IMAGE_TYPES as readonly string[]).includes(m);
}

export type AttachmentKind = "payment_receipt" | "id_document" | "driver_license" | "vehicle_photo" | "other";

export const ATTACHMENT_KINDS: { value: AttachmentKind; label: string }[] = [
  { value: "payment_receipt", label: "comprobante de pago" },
  { value: "id_document", label: "documento de identidad" },
  { value: "driver_license", label: "licencia de conducir" },
  { value: "vehicle_photo", label: "foto de un auto" },
  { value: "other", label: "otro" },
];

export type ReceiptData = {
  amount: number | null;
  currency: "ARS" | "USD" | null;
  /** "YYYY-MM-DD" */
  date: string | null;
  /** "HH:mm" */
  time: string | null;
  bank: string | null;
  payerName: string | null;
  payeeName: string | null;
  /** CBU, CVU o alias del destinatario, tal como figura. */
  payeeAccount: string | null;
  operationNumber: string | null;
};

/** Resultado de comparar el comprobante con la reserva del chat (ver receipt.ts). */
export type ReceiptCheck = {
  verdict: "match" | "mismatch" | "unknown";
  /** Lo que coincide, en pocas palabras: "seña", "cuenta propia". */
  matches: string[];
  /** Lo que no coincide o no se pudo comparar, dicho para el equipo. */
  problems: string[];
  /** Lo que no coincide, dicho con amabilidad para el cliente (vacío si coincide o no se pudo comparar). */
  clientProblems: string[];
  /** Montos esperados con los que se comparó, para la nota. */
  expected: string | null;
};

export type AttachmentAnalysis = {
  /** false = no se pudo leer (borroso, cortado, protegido, demasiado grande). */
  readable: boolean;
  kind: AttachmentKind;
  /** Una o dos frases en español de qué es, para el bot y el equipo. */
  description: string;
  receipt: ReceiptData | null;
  check?: ReceiptCheck | null;
  /** Por qué no se analizó, si no se llegó a mandar al modelo. */
  skipped?: "too_large" | "unsupported" | "download_failed" | "model_failed";
};

const text = (v: unknown, max = 120): string | null => {
  if (typeof v !== "string") return null;
  const clean = v.replace(/\s+/g, " ").trim().slice(0, max);
  return clean || null;
};

/** Lo que devuelve el modelo, validado: nada se usa sin pasar por acá. */
export function parseAnalysis(raw: unknown): AttachmentAnalysis {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = ATTACHMENT_KINDS.find((k) => k.value === input.kind)?.value ?? "other";
  const r = (input.receipt && typeof input.receipt === "object" ? input.receipt : null) as Record<string, unknown> | null;
  const amount = r ? Number(r.amount) : NaN;
  const receipt: ReceiptData | null =
    kind === "payment_receipt" && r
      ? {
          amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null,
          currency: r.currency === "USD" ? "USD" : r.currency === "ARS" ? "ARS" : null,
          date: isDateKey(r.date) ? r.date : null,
          time: typeof r.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : null,
          bank: text(r.bank, 60),
          payerName: text(r.payerName, 80),
          payeeName: text(r.payeeName, 80),
          payeeAccount: text(r.payeeAccount, 60),
          operationNumber: text(r.operationNumber, 60),
        }
      : null;
  return {
    readable: input.readable !== false,
    kind,
    description: text(input.description, 400) ?? "",
    receipt,
  };
}

/** Lectura guardada en la base (`WhatsAppMedia.analysis`), o null si no es válida. */
export function storedAnalysis(raw: unknown): AttachmentAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<AttachmentAnalysis>;
  if (typeof value.readable !== "boolean" || typeof value.kind !== "string") return null;
  return value as AttachmentAnalysis;
}

export function isReceipt(a: AttachmentAnalysis | null | undefined): a is AttachmentAnalysis & { receipt: ReceiptData } {
  return Boolean(a && a.readable && a.kind === "payment_receipt" && a.receipt);
}

/** "10/12" o "10/12 14:30". */
export function receiptMoment(r: ReceiptData): string | null {
  if (!r.date) return null;
  const [, m, d] = r.date.split("-");
  return `${d}/${m}${r.time ? ` ${r.time}` : ""}`;
}

export function receiptAmount(r: ReceiptData): string | null {
  return r.amount == null ? null : formatMoney(r.amount, r.currency === "USD" ? "usd" : "ars");
}

/** "Comprobante: $ 45.000, Banco Galicia, op. 123; coincide con la seña." Para la nota interna. */
export function receiptNoteText(r: ReceiptData, check: ReceiptCheck | null | undefined): string {
  const parts = [
    receiptAmount(r) ?? "monto sin leer",
    receiptMoment(r),
    r.bank,
    r.payerName ? `de ${r.payerName}` : null,
    r.payeeName || r.payeeAccount ? `a ${[r.payeeName, r.payeeAccount].filter(Boolean).join(" ")}` : null,
    r.operationNumber ? `op. ${r.operationNumber}` : null,
  ].filter(Boolean);
  const verdict = !check
    ? ""
    : check.verdict === "match"
      ? `; coincide (${check.matches.join(", ")})`
      : check.verdict === "mismatch"
        ? `; no coincide: ${check.problems.join("; ")}`
        : `; sin comparar: ${check.problems.join("; ")}`;
  return `Comprobante: ${parts.join(", ")}${verdict}. Leído por la IA: verificar antes de registrar el pago.`;
}

/** Cómo se cuenta un adjunto en la charla que ve la IA (bot y clasificación). */
export function attachmentTurnText(kindLabel: string, analysis: AttachmentAnalysis | null): string {
  if (!analysis) return `[El cliente mandó ${kindLabel}; no se pudo ver el contenido]`;
  if (analysis.skipped === "too_large") return `[El cliente mandó ${kindLabel} demasiado grande para leerlo: pedile que lo reenvíe como foto o captura]`;
  if (analysis.skipped || !analysis.readable) {
    return `[El cliente mandó ${kindLabel} que no se pudo leer${analysis.description ? ` (${analysis.description})` : ""}: pedile que lo reenvíe]`;
  }
  if (!isReceipt(analysis)) return `[El cliente mandó ${kindLabel}: ${analysis.description || "sin descripción"}]`;
  const r = analysis.receipt;
  const data = [
    receiptAmount(r) ? `monto ${receiptAmount(r)}` : "monto sin leer",
    receiptMoment(r) ? `fecha ${receiptMoment(r)}` : null,
    r.bank ? `banco o billetera ${r.bank}` : null,
    r.payerName ? `titular de origen ${r.payerName}` : null,
    r.payeeName || r.payeeAccount ? `destinatario ${[r.payeeName, r.payeeAccount].filter(Boolean).join(" ")}` : null,
    r.operationNumber ? `operación ${r.operationNumber}` : null,
  ].filter(Boolean);
  const check = analysis.check;
  const verdict = !check
    ? ""
    : check.verdict === "match"
      ? ` Comparado con la reserva: coincide (${check.matches.join(", ")}).`
      : check.verdict === "mismatch"
        ? ` Comparado con la reserva: NO coincide (${check.problems.join("; ")}).`
        : ` No se pudo comparar con una reserva (${check.problems.join("; ")}).`;
  return `[El cliente mandó ${kindLabel}: comprobante de pago leído por el sistema. ${data.join(", ")}.${verdict}]`;
}
