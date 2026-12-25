"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "@/components/ui/section-title";
import { CurrencyTotalsDisplay } from "./currency-totals-display";
import { FundMovementLauncher } from "./fund-movement-launcher";
import { FundMovementList } from "./fund-movement-list";
import { FundYieldLauncher } from "./fund-yield-launcher";
import type { CurrencyTotals } from "@/lib/currency";
import type { FundMovementRow } from "@/lib/investment-funds-queries";

/**
 * "Fondos de inversión" de una cuenta propia (`/caja/saldos/[id]`, arriba de
 * los resúmenes mensuales): saldo actual del fondo + depositar/retirar +
 * «Cargar saldo real» (rendimientos, v159) + historial. Depositar/retirar es
 * informativo — no afecta el saldo de Caja de la cuenta; un rendimiento sí
 * (ver `FundMovement` en el schema). Solo se renderiza si la cuenta tiene el
 * flag activado (Configuración → Medios de pago).
 *
 * El historial arranca plegado ("Mostrar movimientos", junto a depositar/
 * retirar): con el saldo del fondo alcanza para el día a día.
 */
export function FundsSection({
  paymentMethodId,
  balance,
  movements,
}: {
  paymentMethodId: string;
  balance: CurrencyTotals;
  movements: FundMovementRow[];
}) {
  const [showMovements, setShowMovements] = useState(false);
  const [done, setDone] = useState<string>();
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-violet-500/25 bg-violet-500/[0.04] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <SectionTitle>Fondos de inversión</SectionTitle>
            <HelpTip>
              Depositar o retirar solo anota cuánto está invertido: no cambia el saldo de la cuenta. Para anotar lo que
              ganó el fondo, «Cargar saldo real»: el rendimiento sí suma al saldo.
            </HelpTip>
          </div>
          <div className="mt-1">
            <CurrencyTotalsDisplay totals={balance} size="text-xl" />
          </div>
        </div>
        <FundMovementLauncher paymentMethodId={paymentMethodId}>
          <FundYieldLauncher paymentMethodId={paymentMethodId} balance={balance} onDone={setDone} />
          <Button
            type="button"
            variant="secondary"
            aria-expanded={showMovements}
            onClick={() => setShowMovements((v) => !v)}
          >
            {showMovements ? "Ocultar movimientos" : `Mostrar movimientos (${movements.length})`}
          </Button>
        </FundMovementLauncher>
      </div>
      {done && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{done}</p>}
      {showMovements && <FundMovementList movements={movements} />}
    </div>
  );
}
