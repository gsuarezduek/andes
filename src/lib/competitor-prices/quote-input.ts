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
};

export type ParsedQuote = {
  pickupDate: string;
  returnDate: string;
  days: number;
  totalPrice: number;
  dailyPrice: number;
  currency: "ars" | "usd";
  quoteUrl: string | null;
  note: string | null;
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
  };
}
