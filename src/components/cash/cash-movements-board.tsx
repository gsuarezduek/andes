"use client";

import { useState, type CSSProperties } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { MovementDayList } from "./movement-day-list";
import { CashPeriodPicker } from "./cash-period-picker";
import { CashExportButton } from "./cash-export-button";
import { AccountMultiSelect } from "./account-multi-select";
import { OffsetMovementsSection } from "./offset-movements-section";
import { NO_CATEGORY, expandAccountIds, filterCashMovements } from "@/lib/cash-movement-filter";
import { sumByCurrency, type CurrencyTotals } from "@/lib/currency";
import { formatMoney } from "@/lib/contract";
import { filterChipClass } from "./filter-chip";
import type { CashMovementRow, CashOffsetRow } from "@/lib/cash";
import type { CashPeriod } from "@/lib/cash-period";

export type PaymentMethodOption = {
  id: string;
  name: string;
  requiresNote?: boolean;
  ownership: PaymentMethodOwnership;
  parentId?: string | null;
};
export type ExpenseCategoryOption = { id: string; name: string };

type KindFilter = "all" | "income" | "expense";

/**
 * Movimientos del período (v215): una sola lista agrupada por día («Hoy»,
 * «Ayer», «Jueves 10 de diciembre»), con lo que entró y salió cada día, y
 * arriba Todos / Ingresos / Egresos. Antes eran dos columnas que en el
 * celular quedaban una abajo de la otra: para ver los egresos había que
 * bajar todos los ingresos.
 *
 * Filtros en chips en una sola fila: período (navega y trae datos nuevos),
 * cuentas (una o varias, client-side) y categoría (egresos, client-side), y
 * Exportar CSV. La franja de totales muestra lo del período o, con un filtro
 * puesto, lo filtrado; pesos y dólares nunca se suman.
 */
export function CashMovementsBoard({
  incomes,
  expenses,
  offsets = [],
  paymentMethods,
  expenseCategories,
  period,
  periodLabel,
  periodTotals,
}: {
  incomes: CashMovementRow[];
  expenses: CashMovementRow[];
  /** Compensaciones del período: se listan aparte y no suman en nada. */
  offsets?: CashOffsetRow[];
  paymentMethods: PaymentMethodOption[];
  expenseCategories: ExpenseCategoryOption[];
  period: CashPeriod;
  periodLabel: string;
  /** Totales del período calculados en el servidor (sin filtros). */
  periodTotals: { income: CurrencyTotals; expense: CurrencyTotals; net: CurrencyTotals };
}) {
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");

  const expandedIds = expandAccountIds(accountIds, paymentMethods);
  const { incomes: filteredIncomes, expenses: filteredExpenses } = filterCashMovements(
    { incomes, expenses },
    { accountIds: expandedIds, categoryId },
  );
  const selectedAccounts = paymentMethods.filter((m) => accountIds.includes(m.id));
  const filteredOffsets = categoryId
    ? []
    : expandedIds.length
      ? offsets.filter(
          (o) => expandedIds.includes(o.payee?.id ?? "") || expandedIds.includes(o.creditor?.id ?? ""),
        )
      : offsets;
  const selectedSubaccounts = paymentMethods.filter((m) => expandedIds.includes(m.id) && !accountIds.includes(m.id));
  const filtered = accountIds.length > 0 || categoryId !== "";

  const visible = [
    ...(kind === "expense" ? [] : filteredIncomes),
    ...(kind === "income" ? [] : filteredExpenses),
  ];
  const categoryName =
    categoryId === NO_CATEGORY ? "Sin categoría" : expenseCategories.find((c) => c.id === categoryId)?.name;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <CashPeriodPicker period={period} />
        <AccountMultiSelect paymentMethods={paymentMethods} value={accountIds} onChange={setAccountIds} variant="chip" />
        <select
          aria-label="Categoría de egresos"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className={filterChipClass(categoryId !== "", "max-w-52")}
        >
          <option value="">Todas las categorías</option>
          {expenseCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={NO_CATEGORY}>Sin categoría</option>
        </select>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setAccountIds([]);
              setCategoryId("");
            }}
            className="h-10 px-2 text-sm font-medium text-foreground/60 underline underline-offset-2"
          >
            Limpiar
          </button>
        )}
        <div className="ml-auto">
          <CashExportButton
            incomes={incomes}
            expenses={expenses}
            paymentMethods={paymentMethods}
            expenseCategories={expenseCategories}
            period={period}
            periodLabel={periodLabel}
            initialAccountIds={accountIds}
            initialCategoryId={categoryId}
            buttonClassName={filterChipClass(false)}
          />
        </div>
      </div>

      {selectedSubaccounts.length > 0 && (
        <p className="-mt-2 text-xs text-foreground/50">
          Incluye {selectedSubaccounts.length === 1 ? "la subcuenta" : "las subcuentas"}:{" "}
          {selectedSubaccounts.map((m) => m.name).join(", ")}.
        </p>
      )}

      <TotalsStrip
        caption={
          !filtered
            ? periodLabel
            : [
                selectedAccounts.length === 1
                  ? selectedAccounts[0].name
                  : selectedAccounts.length > 1
                    ? `${selectedAccounts.length} cuentas`
                    : null,
                categoryName ? `Categoría: ${categoryName}` : null,
              ]
                .filter(Boolean)
                .join(" · ")
        }
        {...stripTotals(filtered, periodTotals, filteredIncomes, filteredExpenses, selectedAccounts)}
      />

      <div role="group" aria-label="Tipo de movimiento" className="grid grid-cols-3 rounded-xl bg-foreground/5 p-1">
        {(
          [
            ["all", "Todos", filteredIncomes.length + filteredExpenses.length],
            ["income", "Ingresos", filteredIncomes.length],
            ["expense", "Egresos", filteredExpenses.length],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            aria-pressed={kind === key}
            onClick={() => setKind(key)}
            className={`h-9 rounded-lg text-sm font-medium transition-colors ${
              kind === key ? "bg-background text-foreground shadow-sm" : "text-foreground/60"
            }`}
          >
            {label} <span className="text-foreground/45">{count}</span>
          </button>
        ))}
      </div>

      <MovementDayList
        rows={visible}
        paymentMethods={paymentMethods}
        expenseCategories={expenseCategories}
        showTotals
        emptyText={filtered ? "Ningún movimiento con estos filtros." : "Sin movimientos en este período."}
      />

      <OffsetMovementsSection offsets={filteredOffsets} />
    </div>
  );
}

/**
 * Totales de la franja. Sin filtros, los del período (servidor). Con
 * cuentas elegidas: si son todas ajenas, el tercero es «Total entregado»
 * (lo que pasó por ellas); si son todas propias, «Neto»; mezcladas, sin
 * tercero. Con solo categoría, solo los egresos de la categoría.
 */
function stripTotals(
  filtered: boolean,
  periodTotals: { income: CurrencyTotals; expense: CurrencyTotals; net: CurrencyTotals },
  incomes: CashMovementRow[],
  expenses: CashMovementRow[],
  selectedAccounts: PaymentMethodOption[],
): { income?: CurrencyTotals; expense: CurrencyTotals; third?: { label: string; totals: CurrencyTotals } } {
  if (!filtered) {
    return { income: periodTotals.income, expense: periodTotals.expense, third: { label: "Neto", totals: periodTotals.net } };
  }
  const income = sumByCurrency(incomes);
  const expense = sumByCurrency(expenses);
  if (selectedAccounts.length === 0) return { expense };
  const allThirdParty = selectedAccounts.every((m) => m.ownership !== "own");
  const allOwn = selectedAccounts.every((m) => m.ownership === "own");
  if (allThirdParty) {
    return { income, expense, third: { label: "Total entregado", totals: { ars: income.ars + expense.ars, usd: income.usd + expense.usd } } };
  }
  if (allOwn) {
    return { income, expense, third: { label: "Neto", totals: { ars: income.ars - expense.ars, usd: income.usd - expense.usd } } };
  }
  return { income, expense };
}

function TotalsStrip({
  caption,
  income,
  expense,
  third,
}: {
  caption: string;
  income?: CurrencyTotals;
  expense: CurrencyTotals;
  third?: { label: string; totals: CurrencyTotals };
}) {
  const cells: { label: string; totals: CurrencyTotals; tone: string }[] = [
    ...(income ? [{ label: "Ingresos", totals: income, tone: "text-emerald-600 dark:text-emerald-400" }] : []),
    { label: "Egresos", totals: expense, tone: "text-red-600 dark:text-red-400" },
    ...(third ? [{ label: third.label, totals: third.totals, tone: "" }] : []),
  ];
  return (
    <div className="rounded-xl border border-foreground/10 px-3 py-2.5">
      <p className="mb-1.5 truncate text-xs text-foreground/50">{caption}</p>
      {/* En el celular, una fila por total (etiqueta | monto): en 3 columnas de
          ~100 px un «$ 2.227.280,50» se cortaba (v290). Desde `sm`, columnas. */}
      <div
        className="flex flex-col gap-1 sm:grid sm:gap-2 sm:[grid-template-columns:var(--cols)]"
        style={{ "--cols": `repeat(${cells.length}, minmax(0, 1fr))` } as CSSProperties}
      >
        {cells.map((c) => (
          <div key={c.label} className="flex min-w-0 items-baseline justify-between gap-3 sm:block">
            <p className="text-xs text-foreground/50">{c.label}</p>
            <div className="text-right sm:text-left">
              <p className={`text-base font-semibold tabular-nums sm:truncate ${c.tone}`}>{formatMoney(c.totals.ars, "ars")}</p>
              {c.totals.usd !== 0 && (
                <p className={`text-xs font-medium tabular-nums sm:truncate ${c.tone}`}>{formatMoney(c.totals.usd, "usd")}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
