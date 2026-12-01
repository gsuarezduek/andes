import { CURRENCIES, type Currency, type CurrencyTotals } from "@/lib/currency";
import { formatMoney } from "@/lib/contract";
import { formatDateInput, formatTime } from "@/lib/datetime";

/**
 * Arqueo de efectivo (ver `CashCount` en el schema): helpers puros, usados
 * por la tarjeta del Home, la acción que lo guarda y el historial de admin.
 */

/** Redondea a centavos: los saldos salen de sumar `Decimal` pasados a number. */
export function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}

export function roundTotals(t: CurrencyTotals): CurrencyTotals {
  return { ars: roundCents(t.ars), usd: roundCents(t.usd) };
}

/** ¿Los dos montos son iguales al centavo, en las dos monedas? */
export function sameTotals(a: CurrencyTotals, b: CurrencyTotals): boolean {
  return CURRENCIES.every((c) => roundCents(a[c]) === roundCents(b[c]));
}

/** Contado − esperado, por moneda (negativo = falta plata). */
export function cashCountDiff(expected: CurrencyTotals, counted: CurrencyTotals): CurrencyTotals {
  return { ars: roundCents(counted.ars - expected.ars), usd: roundCents(counted.usd - expected.usd) };
}

/**
 * "Faltan $ 12.000 · Sobran US$ 20": solo las monedas con diferencia. Vacío
 * si coincide.
 */
export function describeCashCountDiff(diff: CurrencyTotals): string {
  return CURRENCIES.filter((c) => diff[c] !== 0)
    .map((c: Currency) => `${diff[c] < 0 ? "Faltan" : "Sobran"} ${formatMoney(Math.abs(diff[c]), c)}`)
    .join(" · ");
}

/**
 * Versión corta con signo para la tarjeta del Home ("−$ 12.000 · +US$ 20"):
 * negativo = falta plata. Vacío si coincide.
 */
export function compactCashCountDiff(diff: CurrencyTotals): string {
  return CURRENCIES.filter((c) => diff[c] !== 0)
    .map((c: Currency) => `${diff[c] < 0 ? "−" : "+"}${formatMoney(Math.abs(diff[c]), c)}`)
    .join(" · ");
}

/**
 * Cuándo fue el último arqueo, corto para que la línea "Último: …" de la
 * tarjeta del Home entre en un renglón: "hoy 14:03", "ayer 09:40" o
 * "28/11 18:15" (hora de Mendoza).
 */
export function shortCountWhen(date: Date, now: Date): string {
  const key = formatDateInput(date);
  const time = formatTime(date);
  if (key === formatDateInput(now)) return `hoy ${time}`;
  if (key === formatDateInput(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return `ayer ${time}`;
  const [, month, day] = key.split("-");
  return `${day}/${month} ${time}`;
}
