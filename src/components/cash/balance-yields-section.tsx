"use client";

import { useState } from "react";
import { SectionTitle } from "@/components/ui/section-title";
import { CurrencyTotalsDisplay } from "./currency-totals-display";
import { BalanceYieldLauncher } from "./balance-yield-launcher";
import { FundMovementList } from "./fund-movement-list";
import type { CurrencyTotals } from "@/lib/currency";
import type { FundMovementRow } from "@/lib/investment-funds-queries";

/**
 * "Rendimientos" de una cuenta que rinde sobre el saldo (`/caja/saldos/[id]`,
 * v191, ver `PaymentMethod.yieldsOnBalance`): lo acumulado, «Cargar
 * rendimiento» y el historial (con Eliminar). Sin saldo de fondo ni
 * depósitos/retiros: todo el saldo de la cuenta es lo que rinde.
 */
export function BalanceYieldsSection({
  paymentMethodId,
  total,
  yields,
}: {
  paymentMethodId: string;
  /** Suma de los rendimientos vigentes (con signo). */
  total: CurrencyTotals;
  yields: FundMovementRow[];
}) {
  const [done, setDone] = useState<string>();
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-violet-500/25 bg-violet-500/[0.04] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>Rendimientos</SectionTitle>
          {yields.length > 0 && (
            <div className="mt-1">
              <p className="text-xs text-foreground/60">Acumulado</p>
              <CurrencyTotalsDisplay totals={total} size="text-lg" />
            </div>
          )}
          <p className="mt-1 text-xs text-foreground/50">
            Todo el saldo de esta cuenta rinde. Lo que rindió suma al saldo y al Neto de Reportes; no es un ingreso.
          </p>
        </div>
        <BalanceYieldLauncher paymentMethodId={paymentMethodId} onDone={setDone} />
      </div>
      {done && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{done}</p>}
      <FundMovementList movements={yields} onBalance />
    </div>
  );
}
