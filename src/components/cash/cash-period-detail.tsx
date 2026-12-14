import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { SectionTitle } from "@/components/ui/section-title";
import { CashMovementsBoard, type PaymentMethodOption, type ExpenseCategoryOption } from "./cash-movements-board";
import type {
  CashPeriodDetail as CashPeriodDetailData,
  CashOffsetRow,
  DeletedCashMovementRow,
  CashPeriod,
} from "@/lib/cash";

export function CashPeriodDetail({
  data,
  offsets,
  deleted,
  paymentMethods,
  expenseCategories,
  period,
}: {
  data: CashPeriodDetailData;
  offsets: CashOffsetRow[];
  deleted: DeletedCashMovementRow[];
  paymentMethods: PaymentMethodOption[];
  expenseCategories: ExpenseCategoryOption[];
  period: CashPeriod;
}) {
  return (
    <div className="flex flex-col gap-4">
      {/* Período y totales van en la fila de filtros y la franja del tablero (v215). */}
      <CashMovementsBoard
        incomes={data.incomes}
        expenses={data.expenses}
        offsets={offsets}
        paymentMethods={paymentMethods}
        expenseCategories={expenseCategories}
        period={period}
        periodLabel={data.periodLabel}
        periodTotals={{ income: data.totalIncome, expense: data.totalExpense, net: data.net }}
      />

      <DeletedSection deleted={deleted} />
    </div>
  );
}

/**
 * Movimientos eliminados del período — a diferencia de una edición (que se
 * ve en el lugar mismo del movimiento, dentro de su `MovementRow`), un
 * borrado hace desaparecer la fila del listado, así que necesita este lugar
 * aparte.
 */
function DeletedSection({ deleted }: { deleted: DeletedCashMovementRow[] }) {
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>Movimientos eliminados</SectionTitle>
      {deleted.length === 0 ? (
        <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">
          Sin movimientos eliminados en este período.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {deleted.map((d) => (
            <li key={d.id} className="rounded-lg border border-foreground/10 px-3 py-2 text-sm">
              <p className="text-red-600">
                {d.movementDescription} ({formatMoney(d.movementAmount, d.movementCurrency)}) · Motivo: {d.reason}
              </p>
              <p className="mt-1 text-xs text-foreground/50">
                Eliminado por: {d.deletedByName} · {formatDateTime(d.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
