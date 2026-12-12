"use client";

import type { ComponentProps } from "react";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import { accountBalanceSummary, type AccountLedgerEntry } from "@/lib/account-ledger";
import { groupProviderLedgerByMonth } from "@/lib/provider-ledger-grouping";
import { reconciliationNoun } from "@/lib/cash-count";
import { AccountLedgerMonths } from "./account-ledger-months";
import { Stat, SummaryCard, totalsText } from "./account-tab-panels";

export type LedgerProps = Omit<ComponentProps<typeof AccountLedgerMonths>, "groups" | "currentMonthKey" | "emptyText">;

const isZero = (t: CurrencyTotals) => CURRENCIES.every((c) => t[c] === 0);

/**
 * Pestaña «Balances» de una cuenta propia (`/caja/saldos/[id]`, v193): para el
 * período elegido arriba (`AccountActivityTabs`), lo que entró y salió por
 * Caja, los rendimientos, y si hubo, los traspasos netos y los ajustes de
 * arqueo/conciliación; abajo, el balance del período (lo mismo que suman los
 * meses) y el detalle mes por mes de ese período.
 */
export function AccountBalancesPanel({
  entries,
  caption,
  openMonthKey,
  periodKey,
  showYields,
  ...ledger
}: LedgerProps & {
  /** Las líneas de la cuenta dentro del período, más reciente primero. */
  entries: AccountLedgerEntry[];
  caption: string;
  /** Mes que arranca abierto en el detalle. */
  openMonthKey: string;
  /** Cambia con el período: reinicia la paginación del detalle. */
  periodKey: string;
  /** La cuenta rinde (o rindió): muestra «Rendimientos» aunque sea cero. */
  showYields: boolean;
}) {
  const s = accountBalanceSummary(entries);
  const groups = groupProviderLedgerByMonth(entries, new Date());

  return (
    <div className="flex flex-col gap-3">
      <SummaryCard caption={caption}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Ingresos" value={totalsText(s.income)} tone="text-emerald-700 dark:text-emerald-400" />
          <Stat label="Egresos" value={totalsText(s.expense)} tone="text-red-700 dark:text-red-400" />
          {showYields && (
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
      </SummaryCard>

      <AccountLedgerMonths
        key={periodKey}
        {...ledger}
        groups={groups}
        currentMonthKey={openMonthKey}
        emptyText="Sin movimientos en este período."
      />
    </div>
  );
}
