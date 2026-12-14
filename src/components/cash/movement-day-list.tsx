"use client";

import { useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { MovementRow } from "./movement-row";
import { movementRowKey } from "./movement-row-key";
import type { CashMovementRow } from "@/lib/cash";
import type { CurrencyTotals } from "@/lib/currency";
import { dayHeading, groupMovementsByDay } from "@/lib/cash-day-groups";
import { formatMoney } from "@/lib/contract";
import { formatDateInput } from "@/lib/datetime";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean; ownership: PaymentMethodOwnership };
type ExpenseCategoryOption = { id: string; name: string };

/**
 * Movimientos agrupados por día («Hoy», «Ayer», «Jueves 10 de diciembre»,
 * v215), cada fila con solo la hora. La usan la vista admin (con lo que
 * entró y salió cada día) y la del empleado (sin totales: regla del dueño,
 * un empleado ve cada movimiento, no cuánto entró).
 */
export function MovementDayList({
  rows,
  paymentMethods,
  expenseCategories,
  showTotals = false,
  emptyText,
}: {
  rows: CashMovementRow[];
  paymentMethods: PaymentMethodOption[];
  expenseCategories: ExpenseCategoryOption[];
  showTotals?: boolean;
  emptyText: string;
}) {
  const [todayKey] = useState(() => formatDateInput(new Date()));
  const groups = groupMovementsByDay(rows);

  if (groups.length === 0) {
    return (
      <p className="rounded-xl border border-foreground/10 px-4 py-6 text-center text-sm text-foreground/50">
        {emptyText}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => (
        <section key={g.dayKey} className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 border-b border-foreground/10 pb-1.5">
            <h3 className="text-sm font-semibold">{dayHeading(g.dayKey, todayKey)}</h3>
            {showTotals && <DayTotals income={g.income} expense={g.expense} />}
          </div>
          <ul className="flex flex-col gap-2">
            {g.rows.map((r) => (
              <MovementRow
                key={movementRowKey(r)}
                movement={r}
                tone={r.type === "income" ? "emerald" : "red"}
                paymentMethods={paymentMethods}
                expenseCategories={expenseCategories}
                timeOnly
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Lo que entró y salió un día, por moneda: «+$ 150.000 −$ 2.500». */
function DayTotals({ income, expense }: { income: CurrencyTotals; expense: CurrencyTotals }) {
  const parts: { text: string; tone: string }[] = [];
  for (const currency of ["ars", "usd"] as const) {
    if (income[currency]) {
      parts.push({ text: `+${formatMoney(income[currency], currency)}`, tone: "text-emerald-600 dark:text-emerald-400" });
    }
    if (expense[currency]) {
      parts.push({ text: `−${formatMoney(expense[currency], currency)}`, tone: "text-red-600 dark:text-red-400" });
    }
  }
  return (
    <p className="flex flex-wrap justify-end gap-x-2 text-xs font-medium tabular-nums">
      {parts.map((p) => (
        <span key={p.text} className={p.tone}>
          {p.text}
        </span>
      ))}
    </p>
  );
}
