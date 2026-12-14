"use client";

import { useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { SectionTitle } from "@/components/ui/section-title";
import { CashPeriodPicker } from "./cash-period-picker";
import { MovementRow } from "./movement-row";
import { movementRowKey } from "./movement-row-key";
import type { CashMovementRow } from "@/lib/cash";
import type { CashPeriod } from "@/lib/cash-period";
import { dayHeading, groupMovementsByDay } from "@/lib/cash-day-groups";
import { formatDateInput } from "@/lib/datetime";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean; ownership: PaymentMethodOwnership };
type ExpenseCategoryOption = { id: string; name: string };

/**
 * Ingresos del período — visibles para cualquier rol sin restricción (a
 * diferencia de Egresos, que para un no-admin siguen acotados a "Mis
 * movimientos"). Mismo período/navegación que la vista admin, pero **sin el
 * total del período** (pedido del dueño: un empleado ve cada ingreso, no
 * cuánto entró en total). Un empleado puede pedir editar o eliminar
 * cualquiera, aunque lo haya cargado otra persona: queda pendiente hasta que
 * lo apruebe un admin/finanzas (ver `CashMovementChangeRequest`).
 */
export function IncomesBoard({
  incomes,
  period,
  paymentMethods,
  expenseCategories,
}: {
  incomes: CashMovementRow[];
  period: CashPeriod;
  paymentMethods: PaymentMethodOption[];
  expenseCategories: ExpenseCategoryOption[];
}) {
  const [todayKey] = useState(() => formatDateInput(new Date()));
  // Agrupados por día como la vista admin (v215), pero sin el total de cada día.
  const groups = groupMovementsByDay(incomes);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>Ingresos</SectionTitle>
        <CashPeriodPicker period={period} />
      </div>

      {groups.length === 0 ? (
        <p className="rounded-xl border border-foreground/10 px-4 py-6 text-center text-sm text-foreground/50">
          Sin ingresos en este período.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) => (
            <section key={g.dayKey} className="flex flex-col gap-2">
              <h3 className="border-b border-foreground/10 pb-1.5 text-sm font-semibold">{dayHeading(g.dayKey, todayKey)}</h3>
              <ul className="flex flex-col gap-2">
                {g.rows.map((r) => (
                  <MovementRow
                    key={movementRowKey(r)}
                    movement={r}
                    tone="emerald"
                    paymentMethods={paymentMethods}
                    expenseCategories={expenseCategories}
                    timeOnly
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
