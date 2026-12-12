"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/contract";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import { BalanceYieldLauncher } from "./balance-yield-launcher";
import { FundMovementList } from "./fund-movement-list";
import type { FundMovementRow } from "@/lib/investment-funds-queries";

/**
 * "Rendimientos" de una cuenta que rinde sobre el saldo (`/caja/saldos/[id]`,
 * v191, ver `PaymentMethod.yieldsOnBalance`): lo acumulado, «Cargar
 * rendimiento» y el historial (con Eliminar), plegado. Sin saldo de fondo ni
 * depósitos/retiros: todo el saldo de la cuenta es lo que rinde.
 *
 * Mismo formato compacto que «Conciliar saldo» (`AccountReconcileCard`): van
 * en la misma fila en pantallas anchas.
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
  const [showList, setShowList] = useState(false);
  const [done, setDone] = useState<string>();
  const totalText = CURRENCIES.filter((c) => c === "ars" || total[c] !== 0)
    .map((c) => `${total[c] > 0 ? "+" : ""}${formatMoney(total[c], c)}`)
    .join(" · ");
  const last = yields[0];

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border border-violet-200 bg-violet-50 p-3 dark:border-violet-900 dark:bg-[#1a1528]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Rendimientos</h2>
          <p className="text-xs text-foreground/50">Todo el saldo rinde. Suma al saldo y al Neto, no es un ingreso.</p>
        </div>
        {yields.length > 0 && (
          <p className="shrink-0 text-right text-sm font-semibold text-emerald-700 dark:text-emerald-400">{totalText}</p>
        )}
      </div>
      <BalanceYieldLauncher paymentMethodId={paymentMethodId} onDone={setDone} buttonClassName="h-10 w-full" />
      {done && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{done}</p>}
      {last ? (
        <button
          type="button"
          aria-expanded={showList}
          onClick={() => setShowList((v) => !v)}
          className="self-start text-xs font-medium text-foreground/60 underline"
        >
          {showList ? "Ocultar rendimientos" : `Ver rendimientos (${yields.length})`}
        </button>
      ) : (
        <p className="text-xs text-foreground/50">Todavía no hay rendimientos.</p>
      )}
      {showList && <FundMovementList movements={yields} onBalance />}
    </section>
  );
}
