import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import type { FundMovementRow } from "@/lib/investment-funds-queries";

/**
 * Línea destacada de un rendimiento de fondos (v159) en el historial mensual
 * de la cuenta: verde si es ganancia, roja si el fondo perdió. Se elimina
 * desde el bloque "Fondos de inversión".
 */
export function FundYieldLedgerItem({ movement: m }: { movement: FundMovementRow }) {
  const loss = m.amount < 0;
  return (
    <li
      className={`flex items-center gap-3 rounded-lg border-2 px-3 py-2 text-sm ${loss ? "border-red-500/50 bg-red-500/5" : "border-emerald-500/50 bg-emerald-500/5"}`}
    >
      <div className="min-w-0 flex-1">
        <p className={`truncate font-semibold ${loss ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {loss ? "⚠ Pérdida del fondo" : "Rendimiento del fondo"}
        </p>
        <p className="mt-0.5 truncate text-xs text-foreground/50">
          {m.reportedBalance != null ? `Saldo real ${formatMoney(m.reportedBalance, m.currency)} · ` : ""}
          {m.createdByName}
          {m.apiTokenName ? ` · vía agente «${m.apiTokenName}»` : ""} · {formatDateTime(m.createdAt)}
        </p>
        {m.note && <p className="mt-0.5 truncate text-xs italic text-foreground/60">“{m.note}”</p>}
      </div>
      <span className={`shrink-0 font-semibold ${loss ? "text-red-600" : "text-emerald-600"}`}>
        {loss ? "−" : "+"}
        {formatMoney(Math.abs(m.amount), m.currency)}
      </span>
    </li>
  );
}
