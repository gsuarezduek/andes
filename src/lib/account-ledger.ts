import { CURRENCIES, emptyCurrencyTotals, fiatCurrency, type Currency, type CurrencyTotals } from "@/lib/currency";
import { isAdjustmentActive } from "@/lib/cash-count";
import { formatDateInput } from "@/lib/datetime";
import type { CashCountItem } from "@/lib/cash-count-queries";
import type { CashMovementRow } from "@/lib/cash";
import type { AccountTransferRow } from "@/lib/account-transfers-queries";
import type { FundMovementRow } from "@/lib/investment-funds-queries";
import { balanceDate, isDebited } from "@/lib/deferred-check";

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
 * línea cada uno. Un cheque diferido (v205) va en su fecha de cobro, que es
 * cuando mueve el saldo de la cuenta, y no aparece mientras esté pendiente de
 * débito (`now`). Pura y testeable.
 */
export function buildAccountLedgerEntries(
  movements: CashMovementRow[],
  transfers: AccountTransferRow[],
  accountIds: string[],
  counts: CashCountItem[] = [],
  fundMovements: FundMovementRow[] = [],
  now: Date = new Date(),
): AccountLedgerEntry[] {
  const ids = new Set(accountIds);
  const entries: AccountLedgerEntry[] = movements
    .filter((m) => isDebited(m, now))
    .map((m) => ({ kind: "movement", createdAt: balanceDate(m), movement: m }));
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

/** Egresos de Caja de un conjunto de líneas (sin traspasos, ajustes ni rendimientos). */
function expenseMovements(entries: AccountLedgerEntry[]): CashMovementRow[] {
  return entries.flatMap((e) => (e.kind === "movement" && e.movement.type === "expense" ? [e.movement] : []));
}

/**
 * Pestaña «Comisiones» (v196): las automáticas (`isCommission`, generadas por
 * el medio de pago) y las cargadas a mano en una categoría de comisiones
 * (`commissionCategoryIds`, por id). `incomeShare`: el total de comisiones en
 * pesos sobre lo ingresado en pesos (null sin ingresos). Pura y testeable.
 */
export type AccountCommissionSummary = {
  automatic: CurrencyTotals;
  manual: CurrencyTotals;
  total: CurrencyTotals;
  incomeShare: number | null;
  movements: CashMovementRow[];
};

export function accountCommissionSummary(
  entries: AccountLedgerEntry[],
  commissionCategoryIds: Iterable<string>,
): AccountCommissionSummary {
  const categories = new Set(commissionCategoryIds);
  const automatic = emptyCurrencyTotals();
  const manual = emptyCurrencyTotals();
  const movements: CashMovementRow[] = [];
  for (const m of expenseMovements(entries)) {
    if (m.isCommission) automatic[m.currency] += m.amount;
    else if (m.categoryId && categories.has(m.categoryId)) manual[m.currency] += m.amount;
    else continue;
    movements.push(m);
  }
  const total = emptyCurrencyTotals();
  for (const c of CURRENCIES) {
    automatic[c] = Math.round(automatic[c] * 100) / 100;
    manual[c] = Math.round(manual[c] * 100) / 100;
    total[c] = Math.round((automatic[c] + manual[c]) * 100) / 100;
  }
  const income = accountBalanceSummary(entries).income.ars;
  return { automatic, manual, total, incomeShare: income > 0 ? total.ars / income : null, movements };
}

/**
 * Pestaña «Rendimientos» (v196): ganancias y pérdidas (en positivo), el neto,
 * y el neto de cada mes ("YYYY-MM", más nuevo primero). Pura y testeable.
 */
export type AccountYieldSummary = {
  gains: CurrencyTotals;
  losses: CurrencyTotals;
  net: CurrencyTotals;
  byMonth: { key: string; net: CurrencyTotals }[];
  rows: FundMovementRow[];
};

export function accountYieldSummary(entries: AccountLedgerEntry[]): AccountYieldSummary {
  const gains = emptyCurrencyTotals();
  const losses = emptyCurrencyTotals();
  const months = new Map<string, CurrencyTotals>();
  const rows: FundMovementRow[] = [];
  for (const e of entries) {
    if (e.kind !== "fundYield") continue;
    const { amount, currency, createdAt } = e.fundMovement;
    if (amount > 0) gains[currency] += amount;
    else losses[currency] -= amount;
    const key = formatDateInput(createdAt).slice(0, 7);
    const month = months.get(key) ?? emptyCurrencyTotals();
    month[currency] += amount;
    months.set(key, month);
    rows.push(e.fundMovement);
  }
  const round = (t: CurrencyTotals) => {
    for (const c of CURRENCIES) t[c] = Math.round(t[c] * 100) / 100 || 0;
    return t;
  };
  const net = emptyCurrencyTotals();
  for (const c of CURRENCIES) net[c] = gains[c] - losses[c];
  return {
    gains: round(gains),
    losses: round(losses),
    net: round(net),
    byMonth: [...months.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([key, t]) => ({ key, net: round(t) })),
    rows,
  };
}

/**
 * Pestaña «Por categoría» (v196): los egresos de Caja agrupados por categoría
 * (sin categoría = `id` null), una lista por moneda, de mayor a menor. El
 * nombre es el congelado en el movimiento (`categoryName`); si falta, el de
 * `names` (las categorías actuales). Pura y testeable.
 */
export type AccountCategoryRow = { id: string | null; name: string; total: number; movements: CashMovementRow[] };

export function accountExpensesByCategory(
  entries: AccountLedgerEntry[],
  names: ReadonlyMap<string, string> = new Map(),
): Record<Currency, AccountCategoryRow[]> {
  const byCurrency = { ars: new Map<string, AccountCategoryRow>(), usd: new Map<string, AccountCategoryRow>() };
  for (const m of expenseMovements(entries)) {
    const key = m.categoryId ?? "";
    const map = byCurrency[m.currency];
    const fallback = m.categoryId ? (names.get(m.categoryId) ?? "Categoría sin nombre") : "Sin categoría";
    const row = map.get(key) ?? { id: m.categoryId, name: m.categoryName ?? fallback, total: 0, movements: [] };
    if (m.categoryName && row.name === fallback) row.name = m.categoryName;
    row.total += m.amount;
    row.movements.push(m);
    map.set(key, row);
  }
  const sorted = (map: Map<string, AccountCategoryRow>) =>
    [...map.values()]
      .map((r) => ({ ...r, total: Math.round(r.total * 100) / 100 }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return { ars: sorted(byCurrency.ars), usd: sorted(byCurrency.usd) };
}
