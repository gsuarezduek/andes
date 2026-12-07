import { emptyCurrencyTotals, type Currency, type CurrencyTotals } from "@/lib/currency";
import { formatDateInput } from "@/lib/datetime";

export type FundMovementKind = "deposit" | "withdrawal" | "yield";

export type FundMovementAmount = {
  type: FundMovementKind;
  /** Positivo en depósitos y retiros; con signo en un rendimiento (negativo = pérdida del fondo). */
  amount: number;
  currency: Currency;
  createdAt: Date;
};

/** Cuánto mueve un movimiento el saldo del fondo. */
function fundDelta(m: FundMovementAmount): number {
  return m.type === "withdrawal" ? -m.amount : m.amount;
}

/** Saldo actual de un fondo (depósitos − retiros + rendimientos), histórico completo. Pura. */
export function fundBalance(movements: FundMovementAmount[]): CurrencyTotals {
  const totals = emptyCurrencyTotals();
  for (const m of movements) totals[m.currency] += fundDelta(m);
  return totals;
}

/**
 * Saldo acumulado del fondo al cierre de un mes calendario (hora Mendoza,
 * `monthKey` "YYYY-MM") — para la línea "En Fondos" del resumen mensual de la
 * cuenta. Compara lexicográficamente, válido porque "YYYY-MM" ordena igual
 * que la fecha real. Pura.
 */
export function fundBalanceAtMonthEnd(movements: FundMovementAmount[], monthKey: string): CurrencyTotals {
  const totals = emptyCurrencyTotals();
  for (const m of movements) {
    if (formatDateInput(m.createdAt).slice(0, 7) > monthKey) continue;
    totals[m.currency] += fundDelta(m);
  }
  return totals;
}

/**
 * Rendimiento de un fondo a partir de su saldo real (v159): lo que informa
 * el banco/broker menos lo que tenemos registrado, redondeado a centavos.
 * Positivo = ganancia, negativo = pérdida. Pura.
 */
export function fundYield(recorded: number, real: number): number {
  return Math.round((real - recorded) * 100) / 100 || 0; // sin -0
}
