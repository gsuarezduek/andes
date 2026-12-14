"use client";

import { useRouter } from "next/navigation";
import { DateField } from "@/components/ui/fields";
import { CASH_PERIOD_OPTIONS, type CashPeriod } from "@/lib/cash-period";
import { formatDateInput } from "@/lib/datetime";
import { filterChipClass } from "./filter-chip";

type PeriodKind = CashPeriod["kind"];

/**
 * Filtro de fecha de Caja: Hoy / Esta semana / Este mes / Mes anterior /
 * rango de fechas, como chip (v215: un `<select>` nativo con forma de chip,
 * que en el celular abre la rueda del sistema). Cada cambio navega para que
 * el server traiga los movimientos de ese rango. Con «Rango de fechas»
 * aparecen dos fechas tipeables (`DateField`) abajo; cada una navega recién
 * cuando está completa.
 */
export function CashPeriodPicker({ period }: { period: CashPeriod }) {
  const router = useRouter();
  const today = formatDateInput(new Date());
  const from = period.kind === "date" ? period.from : today;
  const to = period.kind === "date" ? period.to : today;

  function goTo(kind: PeriodKind) {
    if (kind === "date") router.push(`/caja?period=date&from=${from}&to=${to}`);
    else router.push(`/caja?period=${kind}`);
  }

  function updateRange(nextFrom: string, nextTo: string) {
    // DateField avisa también mientras se tipea (con el valor anterior): solo un cambio real navega.
    if (!nextFrom || !nextTo || (nextFrom === from && nextTo === to)) return;
    router.push(`/caja?period=date&from=${nextFrom}&to=${nextTo}`);
  }

  return (
    <>
      <select
        aria-label="Período"
        value={period.kind}
        onChange={(e) => goTo(e.target.value as PeriodKind)}
        className={filterChipClass(period.kind !== "today")}
      >
        {CASH_PERIOD_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {period.kind === "date" && (
        <div className="grid w-full grid-cols-2 gap-2">
          <DateField
            key={`from-${from}`}
            id="cashPeriodFrom"
            label="Desde"
            value={from}
            onChange={(v) => updateRange(v, to)}
          />
          <DateField key={`to-${to}`} id="cashPeriodTo" label="Hasta" value={to} onChange={(v) => updateRange(from, v)} />
        </div>
      )}
    </>
  );
}
