import { CURRENCIES, emptyCurrencyTotals, fiatCurrency, type Currency, type CurrencyTotals } from "@/lib/currency";
import { isAdjustmentActive } from "@/lib/cash-count";
import type { CashCountItem } from "@/lib/cash-count-queries";
import type { CashMovementRow } from "@/lib/cash";
import type { AccountTransferRow } from "@/lib/account-transfers-queries";
import type { FundMovementRow } from "@/lib/investment-funds-queries";

/**
 * Una línea del historial mensual de una cuenta propia (`/caja/saldos/[id]`):
 * un ingreso/egreso de Caja, o un traspaso visto desde esta cuenta ("in" =
 * entra plata, va con los ingresos; "out" = sale, va con los egresos).
 */
export type AccountLedgerEntry =
  | { kind: "movement"; createdAt: Date; movement: CashMovementRow }
  | { kind: "transfer"; createdAt: Date; direction: "in" | "out"; transfer: AccountTransferRow }
  /** Ajuste de arqueo/conciliación vigente (v157), una línea por moneda: negativo = pérdida (va con los egresos). */
  | { kind: "adjustment"; createdAt: Date; currency: Currency; amount: number; count: CashCountItem }
  /** Rendimiento de un fondo de inversión (v159): negativo = pérdida del fondo (va con los egresos). */
  | { kind: "fundYield"; createdAt: Date; fundMovement: FundMovementRow };

/** Si la línea suma plata a la cuenta (columna Ingresos) o la resta (Egresos). */
export function isLedgerEntryIn(e: AccountLedgerEntry): boolean {
  if (e.kind === "movement") return e.movement.type === "income";
  if (e.kind === "transfer") return e.direction === "in";
  if (e.kind === "fundYield") return e.fundMovement.amount > 0;
  return e.amount > 0;
}

/**
 * Junta los movimientos de la cuenta con sus traspasos, más reciente primero
 * (lo que espera `groupProviderLedgerByMonth`). `accountIds` = la cuenta y
 * sus subcuentas: un traspaso entre dos de ellas aparece de los dos lados
 * (sale y entra), así el mes no cambia. Los arqueos con un ajuste vigente
 * suman una línea por moneda ajustada, en la fecha del arqueo; los
 * rendimientos de fondos (`fundMovements`, solo se toman los `yield`), una
 * línea cada uno. Pura y testeable.
 */
export function buildAccountLedgerEntries(
  movements: CashMovementRow[],
  transfers: AccountTransferRow[],
  accountIds: string[],
  counts: CashCountItem[] = [],
  fundMovements: FundMovementRow[] = [],
): AccountLedgerEntry[] {
  const ids = new Set(accountIds);
  const entries: AccountLedgerEntry[] = movements.map((m) => ({ kind: "movement", createdAt: m.createdAt, movement: m }));
  for (const t of transfers) {
    if (t.fromAccountId !== null && ids.has(t.fromAccountId)) {
      entries.push({ kind: "transfer", createdAt: t.createdAt, direction: "out", transfer: t });
    }
    if (t.toAccountId !== null && ids.has(t.toAccountId)) {
      entries.push({ kind: "transfer", createdAt: t.createdAt, direction: "in", transfer: t });
    }
  }
  for (const c of counts) {
    if (!isAdjustmentActive(c)) continue;
    for (const currency of CURRENCIES) {
      if (c.adjustment[currency] !== 0) {
        entries.push({ kind: "adjustment", createdAt: c.createdAt, currency, amount: c.adjustment[currency], count: c });
      }
    }
  }
  for (const f of fundMovements) {
    if (f.type === "yield" && f.amount !== 0) entries.push({ kind: "fundYield", createdAt: f.createdAt, fundMovement: f });
  }
  return entries.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * Lo que entró y salió de la cuenta en un conjunto de líneas (un mes),
 * incluidos los traspasos con el monto del lado de esta cuenta. El lado en
 * BTC de un traspaso no suma: es de una cuenta Bitcoin, que no usa esta
 * vista. Pura y testeable.
 */
export function accountLedgerTotals(entries: AccountLedgerEntry[]): { income: CurrencyTotals; expense: CurrencyTotals } {
  const income = emptyCurrencyTotals();
  const expense = emptyCurrencyTotals();
  for (const e of entries) {
    if (e.kind === "movement") {
      if (e.movement.type === "income") income[e.movement.currency] += e.movement.amount;
      else if (e.movement.type === "expense") expense[e.movement.currency] += e.movement.amount;
      continue;
    }
    if (e.kind === "adjustment") {
      if (e.amount > 0) income[e.currency] += e.amount;
      else expense[e.currency] -= e.amount;
      continue;
    }
    if (e.kind === "fundYield") {
      const { amount, currency } = e.fundMovement;
      if (amount > 0) income[currency] += amount;
      else expense[currency] -= amount;
      continue;
    }
    const t = e.transfer;
    const currency = fiatCurrency(e.direction === "in" ? t.toCurrency : t.fromCurrency);
    if (!currency) continue;
    if (e.direction === "in") income[currency] += t.toAmount;
    else expense[currency] += t.fromAmount;
  }
  return { income, expense };
}

/**
 * Resumen de la pestaña «Balances» de una cuenta (v193) para un período: lo
 * que entró y salió por Caja (ingresos y egresos), los rendimientos (fondos o
 * sobre el saldo, con signo), los traspasos netos y los ajustes de arqueo o
 * conciliación (con signo). `balance` es la suma de todo: lo mismo que el
 * "Balance del mes" del historial (`accountLedgerTotals`), pero desglosado.
 * Pura y testeable.
 */
export type AccountBalanceSummary = {
  income: CurrencyTotals;
  expense: CurrencyTotals;
  yields: CurrencyTotals;
  transfers: CurrencyTotals;
  adjustments: CurrencyTotals;
  balance: CurrencyTotals;
};

export function accountBalanceSummary(entries: AccountLedgerEntry[]): AccountBalanceSummary {
  const income = emptyCurrencyTotals();
  const expense = emptyCurrencyTotals();
  const yields = emptyCurrencyTotals();
  const transfers = emptyCurrencyTotals();
  const adjustments = emptyCurrencyTotals();
  for (const e of entries) {
    if (e.kind === "movement") {
      if (e.movement.type === "income") income[e.movement.currency] += e.movement.amount;
      else if (e.movement.type === "expense") expense[e.movement.currency] += e.movement.amount;
    } else if (e.kind === "fundYield") {
      yields[e.fundMovement.currency] += e.fundMovement.amount;
    } else if (e.kind === "adjustment") {
      adjustments[e.currency] += e.amount;
    } else {
      const t = e.transfer;
      const currency = fiatCurrency(e.direction === "in" ? t.toCurrency : t.fromCurrency);
      if (!currency) continue;
      transfers[currency] += e.direction === "in" ? t.toAmount : -t.fromAmount;
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100 || 0;
  const balance = emptyCurrencyTotals();
  for (const c of CURRENCIES) {
    for (const t of [income, expense, yields, transfers, adjustments]) t[c] = round(t[c]);
    balance[c] = round(income[c] - expense[c] + yields[c] + transfers[c] + adjustments[c]);
  }
  return { income, expense, yields, transfers, adjustments, balance };
}
