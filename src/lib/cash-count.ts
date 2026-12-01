import { CURRENCIES, type Currency, type CurrencyTotals } from "@/lib/currency";
import { formatMoney } from "@/lib/contract";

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
