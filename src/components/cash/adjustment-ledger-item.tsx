import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { adjustmentLabel } from "@/lib/cash-count";
import type { Currency } from "@/lib/currency";
import type { CashCountItem } from "@/lib/cash-count-queries";

/**
 * Línea destacada de un ajuste de arqueo/conciliación (v157) en el historial
 * mensual de la cuenta: roja si es pérdida, verde si es sobrante. Linkea al
 * historial de controles (`#arqueos`), donde se ve el detalle y se anula.
 */
export function AdjustmentLedgerItem({
  count,
  currency,
  amount,
  isCash,
}: {
  count: CashCountItem;
  currency: Currency;
  amount: number;
  isCash: boolean;
}) {
  const loss = amount < 0;
  const note = count.reviewNote ?? count.note;
  return (
    <li
      className={`rounded-lg border-2 text-sm ${loss ? "border-red-500/50 bg-red-500/5" : "border-emerald-500/50 bg-emerald-500/5"}`}
    >
      <a href="#arqueos" className="flex w-full items-center gap-3 px-3 py-2 text-left">
        <div className="min-w-0 flex-1">
          <p className={`truncate font-semibold ${loss ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
            {loss ? "⚠ " : ""}
            {adjustmentLabel(amount, isCash)}
          </p>
          <p className="mt-0.5 truncate text-xs text-foreground/50">
            Ajustó {count.adjustedByName ?? "—"} · {formatDateTime(count.createdAt)}
          </p>
          {note && <p className="mt-0.5 truncate text-xs italic text-foreground/60">“{note}”</p>}
        </div>
        <span className={`shrink-0 font-semibold ${loss ? "text-red-600" : "text-emerald-600"}`}>
          {loss ? "−" : "+"}
          {formatMoney(Math.abs(amount), currency)}
        </span>
      </a>
    </li>
  );
}
