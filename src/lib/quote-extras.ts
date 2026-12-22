/**
 * Extras de la web en un presupuesto del Calendario (v230): el mismo checklist
 * que el alta de una reserva (opcionales de VikRentCar, `WpOptional`). Se
 * guardan en `RentalQuote.extras` con el nombre y el importe congelados, se
 * suman al total como el traslado (con el descuento por medio de pago, sin el
 * de alquiler largo) y pasan a la reserva con «Pasar a reserva».
 * Pura y sin `server-only`.
 */
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { EXTRA_MAX_QTY, dayRentFor, extraLineAmount, type ExtraChoice, type WebExtra } from "@/lib/rental-price";
import { longRentalTierFor, type LongRentalTier } from "@/lib/long-rental-discount";

export type QuoteExtra = { wpId: number; name: string; qty: number; amount: number };

/** Lo guardado en `RentalQuote.extras` (JSON) → lista válida; lo raro se descarta. */
export function parseQuoteExtras(raw: unknown): QuoteExtra[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const { wpId, name, qty, amount } = e as Record<string, unknown>;
    if (typeof wpId !== "number" || typeof name !== "string" || typeof qty !== "number" || typeof amount !== "number") {
      return [];
    }
    return qty > 0 ? [{ wpId, name, qty, amount }] : [];
  });
}

/**
 * Un día de alquiler del presupuesto, para el permiso de cruce a Chile: el
 * «Total estimado» es el alquiler de lista, así que se le aplica el descuento
 * por alquiler largo (como en `quotePriceOptions`) antes de dividir por los
 * días (v247). Sin extras, traslado ni descuento acordado.
 */
export function quoteDayRent(listRent: number | null, days: number, tiers: LongRentalTier[]): number | null {
  if (listRent == null || !Number.isFinite(listRent)) return null;
  const pct = longRentalTierFor(days, tiers)?.percent ?? 0;
  return dayRentFor(listRent * (1 - pct / 100), days);
}

/**
 * Elección del checklist → extras del presupuesto, con el importe para esos
 * días. `dayRent` = un día de alquiler, para el permiso de cruce a Chile.
 */
export function quoteExtrasFromChoices(
  choices: ExtraChoice[],
  catalog: WebExtra[],
  days: number,
  dayRent: number | null = null,
): QuoteExtra[] {
  const byId = new Map(catalog.map((e) => [e.wpId, e]));
  const seen = new Set<number>();
  return choices.flatMap((c) => {
    const e = byId.get(c.wpId);
    if (!e || seen.has(c.wpId)) return [];
    const qty = e.hasMany ? Math.min(EXTRA_MAX_QTY, Math.max(0, Math.floor(c.qty))) : c.qty > 0 ? 1 : 0;
    if (qty === 0) return [];
    seen.add(c.wpId);
    return [{ wpId: e.wpId, name: e.name, qty, amount: extraLineAmount(e, qty, days, dayRent) }];
  });
}

export function quoteExtrasTotal(extras: QuoteExtra[]): number {
  return extras.reduce((sum, e) => sum + e.amount, 0);
}

export function quoteExtraChoices(extras: QuoteExtra[]): ExtraChoice[] {
  return extras.map((e) => ({ wpId: e.wpId, qty: e.qty }));
}

/** «Silla de bebé ×2, GPS» */
export function quoteExtrasLabel(extras: QuoteExtra[]): string {
  return extras.map((e) => (e.qty > 1 ? `${e.name} ×${e.qty}` : e.name)).join(", ");
}

/** Línea del mensaje de WhatsApp (va con el traslado, arriba de los precios). */
export function formatExtrasLine(extras: QuoteExtra[], currency: Currency = "ars"): string | null {
  if (extras.length === 0) return null;
  const parts = extras.map((e) => `${e.qty > 1 ? `${e.name} ×${e.qty}` : e.name} (${formatMoney(e.amount, currency)})`);
  return `➕ Extras: ${parts.join(", ")} (incluidos en el total)`;
}
