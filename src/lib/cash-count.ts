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

/**
 * Cómo se llama el control según la cuenta: "arqueo" se cuentan billetes
 * (efectivo); en un banco o billetera virtual es una "conciliación" contra el
 * saldo del home banking. Mismo mecanismo (ver `CashCount`, v157).
 */
export function reconciliationNoun(isCash: boolean): "arqueo" | "conciliación" {
  return isCash ? "arqueo" : "conciliación";
}

/** "Pérdida por arqueo" / "Sobrante por conciliación", según el signo del ajuste. */
export function adjustmentLabel(amount: number, isCash: boolean): string {
  return `${amount < 0 ? "Pérdida" : "Sobrante"} por ${reconciliationNoun(isCash)}`;
}

/** Un ajuste está vigente si se aplicó y nadie lo anuló. */
export function isAdjustmentActive(c: { adjustedAt: Date | null; adjustmentVoidedAt: Date | null }): boolean {
  return c.adjustedAt != null && c.adjustmentVoidedAt == null;
}

/**
 * Pérdidas y sobrantes de un conjunto de ajustes vigentes, por moneda y en
 * positivo (una fila puede tener pesos de menos y dólares de más: cada
 * moneda va a su lado). Pura y testeable.
 */
export function summarizeAdjustments(adjustments: CurrencyTotals[]): { losses: CurrencyTotals; gains: CurrencyTotals } {
  const losses: CurrencyTotals = { ars: 0, usd: 0 };
  const gains: CurrencyTotals = { ars: 0, usd: 0 };
  for (const a of adjustments) {
    for (const c of CURRENCIES) {
      if (a[c] < 0) losses[c] = roundCents(losses[c] - a[c]);
      else if (a[c] > 0) gains[c] = roundCents(gains[c] + a[c]);
    }
  }
  return { losses, gains };
}

/**
 * Resumen de los arqueos/conciliaciones de un período, para el encabezado del
 * historial de una cuenta (v183): cuántos se hicieron, cuántos coincidieron y
 * las pérdidas/sobrantes de los ajustes vigentes. Pura y testeable.
 */
export function summarizeCashCounts(
  items: { matches: boolean; adjustment: CurrencyTotals; adjustedAt: Date | null; adjustmentVoidedAt: Date | null }[],
): { count: number; matching: number; withDiff: number; losses: CurrencyTotals; gains: CurrencyTotals } {
  const matching = items.filter((c) => c.matches).length;
  return {
    count: items.length,
    matching,
    withDiff: items.length - matching,
    ...summarizeAdjustments(items.filter(isAdjustmentActive).map((c) => c.adjustment)),
  };
}

/**
 * Pérdidas y sobrantes en pesos para Reportes: cada moneda de cada ajuste se
 * pasa a pesos con `toArsAt` (el valor del USD vigente en la fecha del
 * arqueo). Lo que no se puede convertir (sin valor del USD) se cuenta en
 * `unconverted`. Pura y testeable.
 */
export function adjustmentTotalsArs(
  rows: { at: Date; adjustment: CurrencyTotals }[],
  toArsAt: (amount: number, currency: Currency, at: Date) => number | null,
): { losses: number; gains: number; unconverted: number } {
  let losses = 0;
  let gains = 0;
  let unconverted = 0;
  for (const r of rows) {
    for (const c of CURRENCIES) {
      const amount = r.adjustment[c];
      if (amount === 0) continue;
      const ars = toArsAt(Math.abs(amount), c, r.at);
      if (ars == null) {
        unconverted += 1;
        continue;
      }
      if (amount < 0) losses += ars;
      else gains += ars;
    }
  }
  return { losses: roundCents(losses), gains: roundCents(gains), unconverted };
}

export type CashCountStatus = "ok" | "adjusted" | "pending" | "reviewed";

/**
 * Estado de un arqueo para mostrar: ok = coincidía; adjusted = no coincidía
 * y el ajuste está vigente; pending = diferencia sin revisar; reviewed =
 * revisada sin ajustar (o con el ajuste anulado).
 */
export function cashCountStatus(c: {
  matches: boolean;
  reviewedAt: Date | null;
  adjustedAt: Date | null;
  adjustmentVoidedAt: Date | null;
}): CashCountStatus {
  if (c.matches) return "ok";
  if (isAdjustmentActive(c)) return "adjusted";
  return c.reviewedAt ? "reviewed" : "pending";
}
