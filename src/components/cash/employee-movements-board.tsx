"use client";

import { useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { CashPeriodPicker } from "./cash-period-picker";
import { MovementDayList } from "./movement-day-list";
import type { CashMovementRow } from "@/lib/cash";
import type { CashPeriod } from "@/lib/cash-period";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean; ownership: PaymentMethodOwnership };
type ExpenseCategoryOption = { id: string; name: string };
export type EmployeeMovementsView = "incomes" | "expenses" | "mine";

/**
 * Movimientos de un empleado (v217): un selector «Ingresos · Egresos · Mis
 * movimientos», como el Todos / Ingresos / Egresos de la vista admin, en vez
 * de listas una abajo de la otra. Qué ve (regla del dueño: v29 en
 * `caja-cuentas.md` y v63 de `caja.md`, ampliada en v225):
 *
 * - Ingresos: todos los del período, de cualquiera, por día y sin totales.
 * - Egresos (v225): los del período que cargó un empleado
 *   (`EMPLOYEE_AUTHORED_WHERE`), sin totales. Los de un admin o superior
 *   siguen siendo solo para admin.
 * - Mis movimientos: lo que cargó él este mes (ingresos y egresos).
 *
 * En las tres, editar o eliminar queda como pedido a aprobar. La vista
 * elegida queda en la URL (`?view=expenses|mine`), así sobrevive a recargar.
 */
export function EmployeeMovementsBoard({
  incomes,
  expenses,
  own,
  period,
  paymentMethods,
  expenseCategories,
  initialView,
}: {
  incomes: CashMovementRow[];
  expenses: CashMovementRow[];
  own: CashMovementRow[];
  period: CashPeriod;
  paymentMethods: PaymentMethodOption[];
  expenseCategories: ExpenseCategoryOption[];
  initialView: EmployeeMovementsView;
}) {
  const [view, setView] = useState<EmployeeMovementsView>(initialView);

  function select(next: EmployeeMovementsView) {
    setView(next);
    const url = new URL(window.location.href);
    if (next === "incomes") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    window.history.replaceState(window.history.state, "", url);
  }

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Qué movimientos ver" className="grid grid-cols-3 rounded-xl bg-foreground/5 p-1">
        {(
          [
            ["incomes", "Ingresos", incomes.length],
            ["expenses", "Egresos", expenses.length],
            ["mine", "Míos", own.length],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => select(key)}
            className={`h-9 rounded-lg text-sm font-medium transition-colors ${
              view === key ? "bg-background text-foreground shadow-sm" : "text-foreground/60"
            }`}
          >
            {label} <span className="text-foreground/45">{count}</span>
          </button>
        ))}
      </div>

      {view !== "mine" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <CashPeriodPicker period={period} />
          </div>
          {view === "expenses" && (
            <p className="text-sm text-foreground/60">
              Los egresos que cargaron los empleados. Los de un administrador no se muestran.
            </p>
          )}
          <MovementDayList
            rows={view === "incomes" ? incomes : expenses}
            paymentMethods={paymentMethods}
            expenseCategories={expenseCategories}
            emptyText={view === "incomes" ? "Sin ingresos en este período." : "Sin egresos de empleados en este período."}
          />
        </>
      ) : (
        <>
          <p className="text-sm text-foreground/60">Lo que cargaste este mes: ingresos y egresos.</p>
          <MovementDayList
            rows={own}
            paymentMethods={paymentMethods}
            expenseCategories={expenseCategories}
            emptyText="Todavía no cargaste movimientos este mes."
          />
        </>
      )}
    </div>
  );
}
