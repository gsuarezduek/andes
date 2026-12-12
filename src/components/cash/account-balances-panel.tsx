"use client";

import { useMemo, useState, type ComponentProps } from "react";
import { formatMoney } from "@/lib/contract";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import { formatDateInput } from "@/lib/datetime";
import { accountBalanceSummary, type AccountLedgerEntry } from "@/lib/account-ledger";
import { groupProviderLedgerByMonth } from "@/lib/provider-ledger-grouping";
import {
  invoicingMonthOptions,
  invoicingPeriodCaption,
  isInInvoicingPeriod,
  type InvoicingPeriod,
} from "@/lib/invoicing-period";
import { reconciliationNoun } from "@/lib/cash-count";
import { DatePeriodPicker } from "./date-period-picker";
import { AccountLedgerMonths } from "./account-ledger-months";

type LedgerProps = Omit<ComponentProps<typeof AccountLedgerMonths>, "groups" | "currentMonthKey" | "emptyText">;

/** Pesos siempre; dólares solo si hay. `signed`: con "+" / "−" adelante. */
function totalsText(t: CurrencyTotals, signed = false): string {
  return CURRENCIES.filter((c) => c === "ars" || t[c] !== 0)
    .map((c) =>
      signed && t[c] !== 0 ? `${t[c] < 0 ? "−" : "+"}${formatMoney(Math.abs(t[c]), c)}` : formatMoney(t[c], c),
    )
    .join(" · ");
}

const isZero = (t: CurrencyTotals) => CURRENCIES.every((c) => t[c] === 0);

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-foreground/60">{label}</p>
      <p className={`text-sm font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

/**
 * Pestaña «Balances» de una cuenta propia (`/caja/saldos/[id]`, v193): para el
 * período elegido (arranca en el mes actual; también Total o Personalizado),
 * lo que entró y salió por Caja, los rendimientos, y si hubo, los traspasos
 * netos y los ajustes de arqueo/conciliación; abajo, el balance del período
 * (lo mismo que suman los meses) y el detalle mes por mes de ese período.
 */
export function AccountBalancesPanel({
  entries,
  showYields,
  ...ledger
}: LedgerProps & {
  /** Todas las líneas de la cuenta (`buildAccountLedgerEntries`), más reciente primero. */
  entries: AccountLedgerEntry[];
  /** La cuenta rinde (fondos o sobre el saldo): muestra «Rendimientos» aunque sea cero. */
  showYields: boolean;
}) {
  const [currentMonth] = useState(() => formatDateInput(new Date()).slice(0, 7));
  const [period, setPeriod] = useState<InvoicingPeriod>({ kind: "month", month: currentMonth });

  const monthOptions = useMemo(
    () => invoicingMonthOptions(entries.map((e) => formatDateInput(e.createdAt)), new Date()),
    [entries],
  );
  const inPeriod = useMemo(
    () => entries.filter((e) => isInInvoicingPeriod(formatDateInput(e.createdAt), period)),
    [entries, period],
  );
  const groups = useMemo(() => groupProviderLedgerByMonth(inPeriod, new Date()), [inPeriod]);
  const s = accountBalanceSummary(inPeriod);
  const hasYields = showYields || entries.some((e) => e.kind === "fundYield");
  const periodKey = period.kind === "month" ? period.month : period.kind === "range" ? `${period.from}:${period.to}` : "all";

  return (
    <div className="flex flex-col gap-3">
      <DatePeriodPicker idPrefix="balances" period={period} monthOptions={monthOptions} onChange={setPeriod} />

      <div className="flex flex-col gap-3 rounded-lg border border-foreground/10 p-3">
        <p className="text-xs text-foreground/50">{invoicingPeriodCaption(period)}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Ingresos" value={totalsText(s.income)} tone="text-emerald-700 dark:text-emerald-400" />
          <Stat label="Egresos" value={totalsText(s.expense)} tone="text-red-700 dark:text-red-400" />
          {hasYields && (
            <Stat
              label="Rendimientos"
              value={totalsText(s.yields, true)}
              tone={isZero(s.yields) ? "text-foreground/40" : "text-violet-700 dark:text-violet-400"}
            />
          )}
          {!isZero(s.transfers) && (
            <Stat label="Traspasos (neto)" value={totalsText(s.transfers, true)} tone="text-foreground/80" />
          )}
          {!isZero(s.adjustments) && (
            <Stat
              label={`Ajustes por ${reconciliationNoun(ledger.isCash ?? false)}`}
              value={totalsText(s.adjustments, true)}
              tone="text-amber-700 dark:text-amber-400"
            />
          )}
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-foreground/10 pt-2">
          <p className="text-sm font-medium">Balance del período</p>
          <p className="text-base font-bold tabular-nums">{totalsText(s.balance, true)}</p>
        </div>
      </div>

      <AccountLedgerMonths
        key={periodKey}
        {...ledger}
        groups={groups}
        currentMonthKey={period.kind === "month" ? period.month : currentMonth}
        emptyText="Sin movimientos en este período."
      />
    </div>
  );
}
