/**
 * Comprobantes de pago que el cliente sube en la página de la orden de la web
 * (VikRentCar de MDZ, módulo MDZ-RECEIPTS) para los medios que no se confirman
 * solos (transferencia, Crypto, ACH/Wire, Banco Estado, PIX) — v177.
 *
 * El archivo queda en WordPress: Andes guarda solo la lista
 * (`Rental.bookingReceipts`) y lo pide a andes-sync al abrirlo
 * (`/api/rentals/[id]/receipts/[receiptId]`). Módulo puro: lo usan el sync,
 * la ruta y la pantalla.
 */
import type { RawReceipt } from "@/lib/sync/types";

export type BookingReceipt = {
  /** id del comprobante en WordPress (`vikrentcar_mdz_receipts.id`). */
  id: number;
  /** ISO, hora real (UTC). */
  uploadedAt: string;
  mime: string;
  /** false: cuando lo subió, el auto ya no estaba libre en la web y no se bloqueó. */
  locked: boolean;
};

const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export function toBookingReceipts(raw: RawReceipt[]): BookingReceipt[] {
  return raw
    .filter((r) => Number.isInteger(r.id) && r.id > 0 && Number.isFinite(r.ts) && ALLOWED_MIMES.has(r.mime))
    .map((r) => ({ id: r.id, uploadedAt: new Date(r.ts * 1000).toISOString(), mime: r.mime, locked: r.locked === true }));
}

/** Lee `Rental.bookingReceipts` (Json) sin confiar en su forma. */
export function parseBookingReceipts(value: unknown): BookingReceipt[] {
  if (!Array.isArray(value)) return [];
  const out: BookingReceipt[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== "number" || typeof r.uploadedAt !== "string" || typeof r.mime !== "string") continue;
    if (!ALLOWED_MIMES.has(r.mime) || Number.isNaN(Date.parse(r.uploadedAt))) continue;
    out.push({ id: r.id, uploadedAt: r.uploadedAt, mime: r.mime, locked: r.locked === true });
  }
  return out;
}

export function receiptUrl(rentalId: string, receiptId: number): string {
  return `/api/rentals/${rentalId}/receipts/${receiptId}`;
}

export function isPdfReceipt(r: BookingReceipt): boolean {
  return r.mime === "application/pdf";
}
