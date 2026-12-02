/**
 * Ficha de ingreso (check-in) de una estadía: lógica pura, sin `server-only`
 * a propósito — la usan el formulario (cliente), la acción que guarda y el PDF
 * (servidor) y los tests.
 */
import { z } from "zod";
import { roomCheckInDictionary } from "@/lib/i18n/room-checkin";
import type { ContractText, ContractTexts, ContractVersionFields } from "@/lib/contract-text";
import { joinParagraphs } from "@/lib/contract-text";
import { paymentSchema } from "@/lib/payment-schema";
import type { Locale } from "@/lib/i18n";

/** Lo que se entrega con una habitación si no se configuró otra lista. */
export const DEFAULT_ROOM_INVENTORY: readonly string[] = [
  "Toallas y toallones",
  "Colcha y sábanas",
  "Vajilla para 2",
  "Anafe eléctrico funcionando",
  "Ventilador",
];

export const MAX_INVENTORY_ITEMS = 40;
const MAX_ITEM_LENGTH = 120;

/** Inventario configurado de una habitación (`Room.inventoryItems`), o la lista por defecto. */
export function roomInventoryItems(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const items = raw.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
    if (items.length > 0) return items;
  }
  return [...DEFAULT_ROOM_INVENTORY];
}

/** Texto del formulario de la habitación (un ítem por renglón) → lista limpia. */
export function parseInventoryText(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const item = line.replace(/^[\s•*\-–]+/, "").trim().slice(0, MAX_ITEM_LENGTH);
    if (!item || seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    out.push(item);
    if (out.length >= MAX_INVENTORY_ITEMS) break;
  }
  return out;
}

/** True si la lista es exactamente la por defecto (entonces se guarda null y sigue a la lista del sistema). */
export function isDefaultInventory(items: string[]): boolean {
  return items.length === DEFAULT_ROOM_INVENTORY.length && items.every((x, i) => x === DEFAULT_ROOM_INVENTORY[i]);
}

// ---------------------------------------------------------------------------
// Tarjeta: solo marca y últimos 4 dígitos
// ---------------------------------------------------------------------------

/**
 * Deja solo los últimos 4 dígitos de lo tipeado. Si alguien tipea el número
 * entero, igual se guardan nada más que los últimos 4: el número completo,
 * el vencimiento y el código de seguridad nunca se guardan.
 */
export function cardLast4(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

// ---------------------------------------------------------------------------
// Borrador del formulario + validación por paso
// ---------------------------------------------------------------------------

export const CHECK_IN_STEPS = ["Huésped", "Inventario", "Pago", "Firma"] as const;
export type CheckInStep = (typeof CHECK_IN_STEPS)[number];

export type CheckInDocument = {
  id: string;
  status: "uploading" | "queued" | "done" | "error";
  key?: string;
  preview?: string;
};

export type CheckInDraft = {
  draftId: string;
  language: Locale;
  guestName: string;
  guestDocNumber: string;
  guestNationality: string;
  guestAddress: string;
  guestCountry: string;
  guestPhone: string;
  guestEmail: string;
  emergencyContact: string;
  documents: CheckInDocument[];
  /** ok = está; false = falta; null = sin revisar todavía. */
  inventory: { label: string; ok: boolean | null }[];
  inventoryNotes: string;
  cardBrand: string;
  cardDigits: string;
  signerName: string;
  accepted: boolean;
  signatureKey?: string;
  signaturePendingId?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Primer error del paso, o null si se puede avanzar. */
export function validateCheckInStep(step: CheckInStep, d: CheckInDraft): string | null {
  if (step === "Huésped") {
    if (!d.guestName.trim()) return "Falta el nombre del huésped.";
    if (!d.guestDocNumber.trim()) return "Falta el DNI o pasaporte.";
    if (d.guestEmail.trim() && !EMAIL_RE.test(d.guestEmail.trim())) return "El mail no tiene un formato válido.";
    if (!d.documents.some((x) => x.status !== "error")) return "Falta la foto del documento.";
    if (d.documents.some((x) => x.status === "error")) return "Una foto del documento no se pudo subir: sacala y volvé a cargarla.";
    return null;
  }
  if (step === "Inventario") {
    const pending = d.inventory.filter((i) => i.ok === null).length;
    if (pending > 0) return `Faltan revisar ${pending} ${pending === 1 ? "ítem" : "ítems"} del inventario.`;
    return null;
  }
  if (step === "Pago") {
    if (d.cardDigits.trim() && !cardLast4(d.cardDigits)) return "De la tarjeta, cargá los últimos 4 dígitos.";
    if (d.cardDigits.trim() && !d.cardBrand.trim()) return "Falta la marca de la tarjeta.";
    return null;
  }
  if (!d.accepted) return "El huésped tiene que aceptar las condiciones.";
  if (!d.signerName.trim()) return "Falta la aclaración de la firma.";
  return null;
}

// ---------------------------------------------------------------------------
// Payload que viaja al servidor
// ---------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));

export const roomCheckInInputSchema = z.object({
  draftId: z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/),
  language: z.enum(["es", "en"]),
  guestName: z.string().trim().min(1).max(160),
  guestDocNumber: z.string().trim().min(1).max(40),
  guestNationality: optionalText(80),
  guestAddress: optionalText(240),
  guestCountry: optionalText(80),
  guestPhone: optionalText(60),
  guestEmail: optionalText(160).refine((v) => v == null || EMAIL_RE.test(v), "Mail inválido"),
  emergencyContact: optionalText(200),
  documentKeys: z.array(z.string().max(300)).min(1).max(6),
  inventory: z
    .array(z.object({ label: z.string().trim().min(1).max(MAX_ITEM_LENGTH), ok: z.boolean() }))
    .max(MAX_INVENTORY_ITEMS),
  inventoryNotes: optionalText(2000),
  cardBrand: optionalText(30),
  /** Ya recortado a 4 dígitos en el cliente; el servidor lo vuelve a recortar. */
  cardLast4: z.string().regex(/^\d{4}$/).nullable(),
  guarantee: paymentSchema.nullable(),
  contractVersionId: z.string().nullable(),
  signatureKey: z.string().max(300),
  signerName: z.string().trim().min(1).max(160),
});
export type RoomCheckInInput = z.input<typeof roomCheckInInputSchema>;

/** Las claves subidas tienen que ser de ESTE borrador (nadie adjunta archivos de otro). */
export function keysBelongToDraft(draftId: string, keys: string[]): boolean {
  const prefix = `uploads/${draftId}/`;
  return keys.every((k) => k.startsWith(prefix) && !k.includes(".."));
}

// ---------------------------------------------------------------------------
// Condiciones (contrato) de habitaciones
// ---------------------------------------------------------------------------

export function defaultRoomContractText(locale: Locale): ContractText {
  const legal = roomCheckInDictionary(locale).legal;
  return { title: legal.title, paragraphs: [...legal.paragraphs] };
}

export function defaultRoomContractTexts(): ContractTexts {
  return { es: defaultRoomContractText("es"), en: defaultRoomContractText("en") };
}

export function defaultRoomContractFields(): ContractVersionFields {
  const d = defaultRoomContractTexts();
  return {
    esTitle: d.es.title,
    esBody: joinParagraphs(d.es.paragraphs),
    enTitle: d.en.title,
    enBody: joinParagraphs(d.en.paragraphs),
  };
}

/** Encabezado "Entre DUEK RENT SAS, CUIT…" con los datos de la empresa. */
export function partiesText(
  template: string,
  company: { name: string; legalName: string; cuit: string },
): string {
  return template
    .replaceAll("{legalName}", company.legalName)
    .replaceAll("{cuit}", company.cuit)
    .replaceAll("{company}", company.name.toUpperCase());
}
