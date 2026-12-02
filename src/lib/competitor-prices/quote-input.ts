import { isDateKey } from "@/lib/rooms/dates";
import { dailyFromTotal, normalizeQuoteUrl, rentalDays } from "./manual";

/**
 * Validación y cálculo de una cotización cargada a mano (v132): fechas del
 * alquiler, total, moneda, link y nota → días y precio por día. Pura (sin
 * Prisma), compartida por la carga múltiple y el modal de un auto; testeada
 * en `__tests__/quote-input.test.ts`.
 */

export type QuoteInput = {
  pickupDate: string; // "YYYY-MM-DD"
  returnDate: string;
  total: string; // tal cual lo tipeó el usuario
  currency: string;
  quoteUrl: string;
  note?: string;
  /** v135: "available" (default) o "limited"; "unavailable" no lleva precio (ver `parseStockoutInput`). */
  availability?: string;
  /** Modelo que se cotizó de verdad, si no es el auto del catálogo. */
  quotedModel?: string;
  /** Lugar de retiro (ej. "Aeropuerto MDZ"). */
  location?: string;
};

/** Disponibilidad que se elige al cargar una fila. */
export type QuoteAvailability = "available" | "limited" | "unavailable";

export const DEFAULT_QUOTE_LOCATION = "Aeropuerto MDZ";

export type ParsedQuote = {
  pickupDate: string;
  returnDate: string;
  days: number;
  totalPrice: number;
  dailyPrice: number;
  currency: "ars" | "usd";
  quoteUrl: string | null;
  note: string | null;
  availability: "available" | "limited";
  quotedModel: string | null;
  location: string | null;
};

/**
 * Monto tipeado en formato argentino: "246.333", "246333", "246.333,50",
 * "82111,5" o "1,234.50" → número. Un punto seguido de exactamente 3 dígitos
 * (y sin coma) se lee como separador de miles, que es como se escriben los
 * pesos. null si no es un número.
 */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/[$\s]|US/gi, "");
  if (!s) return null;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    // El último separador es el decimal.
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (hasComma) {
    s = s.replace(",", ".");
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseQuoteInput(input: QuoteInput): ParsedQuote | { error: string } {
  if (!isDateKey(input.pickupDate)) return { error: "Falta la fecha de retiro." };
  if (!isDateKey(input.returnDate)) return { error: "Falta la fecha de devolución." };
  const days = rentalDays(input.pickupDate, input.returnDate);
  if (days == null) return { error: "La devolución no puede ser antes del retiro." };
  const totalPrice = parseAmount(input.total);
  if (totalPrice == null || totalPrice <= 0) return { error: "Poné el precio total del alquiler." };
  const url = normalizeQuoteUrl(input.quoteUrl);
  if (url && typeof url === "object") return url;
  return {
    pickupDate: input.pickupDate,
    returnDate: input.returnDate,
    days,
    totalPrice: Math.round(totalPrice * 100) / 100,
    dailyPrice: dailyFromTotal(totalPrice, days),
    currency: input.currency === "usd" ? "usd" : "ars",
    quoteUrl: url,
    note: input.note?.trim() || null,
    availability: input.availability === "limited" ? "limited" : "available",
    quotedModel: input.quotedModel?.trim() || null,
    location: input.location?.trim() || null,
  };
}

/** "Sin disponibilidad": sin precio, pero con fechas (para saber en qué vista cuenta). */
export type ParsedStockout = {
  pickupDate: string;
  returnDate: string;
  days: number;
  quoteUrl: string | null;
  note: string | null;
  location: string | null;
};

export function parseStockoutInput(
  input: Pick<QuoteInput, "pickupDate" | "returnDate" | "quoteUrl" | "note" | "location">,
): ParsedStockout | { error: string } {
  if (!isDateKey(input.pickupDate)) return { error: "Falta la fecha de retiro." };
  if (!isDateKey(input.returnDate)) return { error: "Falta la fecha de devolución." };
  const days = rentalDays(input.pickupDate, input.returnDate);
  if (days == null) return { error: "La devolución no puede ser antes del retiro." };
  const url = normalizeQuoteUrl(input.quoteUrl);
  if (url && typeof url === "object") return url;
  return {
    pickupDate: input.pickupDate,
    returnDate: input.returnDate,
    days,
    quoteUrl: url,
    note: input.note?.trim() || null,
    location: input.location?.trim() || null,
  };
}

/** Una fila de "Cargar precios". */
export type BulkQuoteRow = QuoteInput & {
  competitorId: string;
  categoryId: string;
  label: string;
  availability: QuoteAvailability;
};

export type BulkParsed = {
  prices: { index: number; competitorId: string; categoryId: string | null; label: string; quote: ParsedQuote }[];
  stockouts: {
    index: number;
    competitorId: string;
    categoryId: string;
    carLabel: string | null;
    stockout: ParsedStockout;
  }[];
};

/**
 * Valida todas las filas de "Cargar precios" antes de guardar nada. Una fila
 * "Sin disponibilidad" no lleva precio ni auto, pero sí categoría y fechas; y
 * no puede convivir en el mismo envío con un precio del mismo competidor,
 * categoría y fechas (serían dos datos contradictorios).
 */
export function parseBulkRows(
  rows: BulkQuoteRow[],
  known: { competitorIds: Set<string>; categoryIds: Set<string> },
): BulkParsed | { rowErrors: Record<number, string> } {
  const rowErrors: Record<number, string> = {};
  const out: BulkParsed = { prices: [], stockouts: [] };
  rows.forEach((row, index) => {
    const label = String(row.label ?? "").trim();
    if (!known.competitorIds.has(row.competitorId)) return void (rowErrors[index] = "Elegí el competidor.");
    const categoryId = row.categoryId ? row.categoryId : null;
    if (categoryId && !known.categoryIds.has(categoryId)) return void (rowErrors[index] = "La categoría ya no existe.");
    if (row.availability === "unavailable") {
      if (!categoryId) return void (rowErrors[index] = "Sin disponibilidad: elegí la categoría que no tenían.");
      const stockout = parseStockoutInput(row);
      if ("error" in stockout) return void (rowErrors[index] = stockout.error);
      out.stockouts.push({ index, competitorId: row.competitorId, categoryId, carLabel: label || null, stockout });
      return;
    }
    if (!label) return void (rowErrors[index] = "Falta el auto.");
    const quote = parseQuoteInput(row);
    if ("error" in quote) return void (rowErrors[index] = quote.error);
    // Modelo cotizado igual al auto: no es una sustitución.
    if (quote.quotedModel && quote.quotedModel.toLowerCase() === label.toLowerCase()) quote.quotedModel = null;
    out.prices.push({ index, competitorId: row.competitorId, categoryId, label, quote });
  });
  for (const s of out.stockouts) {
    const clash = out.prices.find(
      (p) =>
        p.competitorId === s.competitorId &&
        p.categoryId === s.categoryId &&
        p.quote.pickupDate === s.stockout.pickupDate &&
        p.quote.returnDate === s.stockout.returnDate,
    );
    if (clash) rowErrors[s.index] = `Contradice la fila ${clash.index + 1}: tiene precio para la misma categoría y fechas.`;
  }
  return Object.keys(rowErrors).length > 0 ? { rowErrors } : out;
}
