"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { SectionTitle } from "@/components/ui/section-title";
import { GuaranteeCard } from "./guarantee-card";
import { MovementRow } from "./movement-row";
import { movementRowKey } from "./movement-row-key";
import { CurrencyTotalsDisplay } from "./currency-totals-display";
import { DatePeriodPicker } from "./date-period-picker";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import type { Guarantees } from "@/lib/cash";
import { invoicingMonthOptions, type InvoicingPeriod } from "@/lib/invoicing-period";
import {
  guaranteeDayKey,
  guaranteeExportQuery,
  isGuaranteeInPeriod,
  summarizeGuarantees,
  type GuaranteeDateBasis,
} from "@/lib/guarantee-filter";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean; ownership: PaymentMethodOwnership };
type ExpenseCategoryOption = { id: string; name: string };

/**
 * Garantías/depósitos (ver `RentalPayment.isGuarantee` en contract.ts): cada
 * una es una tarjeta con sus dos botones — "Devolver" (completa) o "Cobrar"
 * (total o parcial, el resto se devuelve en el mismo paso) — en vez de las
 * viejas columnas Tomadas/Devueltas: al resolverla sale de acá y pasa al
 * historial, colapsado por defecto (mismo patrón que "Historial de notas").
 *
 * Arriba, el mismo selector de período de Facturación (Total / Por mes /
 * Personalizado), por fecha de toma o de resolución, y "Exportar CSV" (admin)
 * con lo que se ve (v164, `src/lib/guarantee-filter.ts`). "En poder de la empresa
 * hoy" no depende del período.
 */
export function GuaranteesSection({
  guarantees,
  canExport,
  paymentMethods,
  expenseCategories,
}: {
  guarantees: Guarantees;
  /** "Exportar CSV": solo acceso admin, como el resto de los CSV (`ROLE_ACCESS`). */
  canExport: boolean;
  paymentMethods: PaymentMethodOption[];
  expenseCategories: ExpenseCategoryOption[];
}) {
  const [period, setPeriod] = useState<InvoicingPeriod>({ kind: "all" });
  const [basis, setBasis] = useState<GuaranteeDateBasis>("taken");
  const filtering = period.kind !== "all";

  const everything = [...guarantees.active, ...guarantees.history];
  const monthOptions = invoicingMonthOptions(
    everything.flatMap((g) => [guaranteeDayKey(g, "taken"), guaranteeDayKey(g, "resolved")].filter((k) => k !== null)),
    new Date(),
  );
  const active = guarantees.active.filter((g) => isGuaranteeInPeriod(g, period, basis));
  const history = guarantees.history.filter((g) => isGuaranteeInPeriod(g, period, basis));
  const summary = summarizeGuarantees([...active, ...history]);

  const pill = (on: boolean) =>
    `rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
      on ? "bg-foreground/10 text-foreground" : "text-foreground/50 hover:text-foreground/70"
    }`;

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-1.5 text-xs text-foreground/50">
        Cómo se cargan
        <HelpTip>Desde «Agregar pago» (entrega, devolución o el detalle de una reserva) marcando «Es una garantía», o desde Movimientos → +Ingreso con la misma casilla.</HelpTip>
      </p>

      <div className="rounded-lg border border-foreground/10 p-3 text-center">
        <p className="text-xs text-foreground/50">En poder de la empresa hoy</p>
        <CurrencyTotalsDisplay totals={guarantees.activeTotal} />
      </div>

      <div className="flex flex-col gap-2">
        <DatePeriodPicker idPrefix="guarantees" period={period} monthOptions={monthOptions} onChange={setPeriod} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {filtering ? (
            <div className="flex items-center gap-1 text-xs text-foreground/50">
              <span>Según fecha de</span>
              <button type="button" className={pill(basis === "taken")} aria-pressed={basis === "taken"} onClick={() => setBasis("taken")}>
                toma
              </button>
              <button
                type="button"
                className={pill(basis === "resolved")}
                aria-pressed={basis === "resolved"}
                onClick={() => setBasis("resolved")}
              >
                resolución
              </button>
            </div>
          ) : (
            <span />
          )}
          {canExport && (
            <a
              href={`/api/caja/guarantees/export${guaranteeExportQuery(period, basis)}`}
              className="rounded-lg border border-foreground/15 px-3 py-1.5 text-xs font-medium text-foreground/70 hover:border-foreground/30"
            >
              Exportar CSV ({summary.count})
            </a>
          )}
        </div>
      </div>

      {filtering && (
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-foreground/10 p-2">
            <p className="text-xs text-foreground/50">Tomado ({summary.count})</p>
            <CurrencyTotalsDisplay totals={summary.taken} size="text-sm" />
          </div>
          <div className="rounded-lg border border-foreground/10 p-2">
            <p className="text-xs text-foreground/50">Cobrado</p>
            <CurrencyTotalsDisplay totals={summary.charged} size="text-sm" />
          </div>
          <div className="rounded-lg border border-foreground/10 p-2">
            <p className="text-xs text-foreground/50">Devuelto</p>
            <CurrencyTotalsDisplay totals={summary.returned} size="text-sm" />
          </div>
        </div>
      )}

      <section className="flex flex-col gap-2">
        <SectionTitle>Activas ({active.length})</SectionTitle>
        {active.length === 0 ? (
          <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">
            {filtering ? "Sin garantías activas en este período." : "Sin garantías activas."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {active.map((g) => (
              <GuaranteeCard key={g.id} guarantee={g} paymentMethods={paymentMethods} />
            ))}
          </ul>
        )}
      </section>

      {history.length > 0 && (
        // Con un período elegido, el historial arranca abierto (la `key` lo remonta).
        <details key={filtering ? "filtered" : "all"} open={filtering}>
          <summary className="cursor-pointer text-xs font-medium text-foreground/60">
            Historial ({history.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-3">
            {history.map((g) => (
              <li key={g.id} className="rounded-lg border border-foreground/10 p-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 whitespace-pre-wrap">{g.description}</p>
                  <span className="shrink-0 font-semibold text-foreground">
                    {formatMoney(g.amount, g.currency)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-foreground/50">
                  {(g.guaranteeChargedAmount ?? 0) > 0 && `Cobrado: ${formatMoney(g.guaranteeChargedAmount, g.currency)}`}
                  {(g.guaranteeChargedAmount ?? 0) > 0 && (g.guaranteeReturnedAmount ?? 0) > 0 && " · "}
                  {(g.guaranteeReturnedAmount ?? 0) > 0 &&
                    `Devuelto: ${formatMoney(g.guaranteeReturnedAmount, g.currency)}`}
                </p>
                <p className="mt-0.5 text-xs text-foreground/50">
                  Tomada: {formatDateTime(g.createdAt)} · {g.paymentMethodName}
                </p>
                <p className="mt-0.5 text-xs text-foreground/50">
                  Resuelto por: {g.guaranteeResolvedByName ?? "—"} ·{" "}
                  {g.guaranteeResolvedAt ? formatDateTime(g.guaranteeResolvedAt) : "—"}
                </p>
                {g.derived.length > 0 && (
                  <ul className="mt-2 flex flex-col gap-2 border-t border-foreground/10 pt-2">
                    {g.derived.map((d) => (
                      <MovementRow
                        key={movementRowKey(d)}
                        movement={d}
                        tone={d.type === "income" ? "emerald" : "red"}
                        paymentMethods={paymentMethods}
                        expenseCategories={expenseCategories}
                      />
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
