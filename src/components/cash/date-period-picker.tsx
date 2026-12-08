"use client";

import { DateField } from "@/components/ui/fields";
import { formatDateInput } from "@/lib/datetime";
import { initialInvoicingRange, type InvoicingPeriod } from "@/lib/invoicing-period";

/**
 * "Total" (todo el historial, la vista de siempre), "Por mes", con flechas
 * para ir al mes anterior/siguiente entre los que tienen datos, o
 * "Personalizado", con fecha desde y hasta. Lo usan Facturación y Garantías
 * (`InvoicingPeriod`, `src/lib/invoicing-period.ts`).
 */
export function DatePeriodPicker({
  idPrefix,
  period,
  monthOptions: options,
  onChange,
}: {
  /** Prefijo de los ids de Desde/Hasta (únicos si hay dos en la misma página). */
  idPrefix: string;
  period: InvoicingPeriod;
  monthOptions: { key: string; label: string }[];
  onChange: (p: InvoicingPeriod) => void;
}) {
  const month = period.kind === "month" ? period.month : null;
  const setMonth = (key: string) => onChange({ kind: "month", month: key });
  const currentKey = formatDateInput(new Date()).slice(0, 7);
  const index = options.findIndex((o) => o.key === month);
  const older = index >= 0 ? options[index + 1] : undefined;
  const newer = index > 0 ? options[index - 1] : undefined;

  const pill = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
      active ? "bg-foreground text-background" : "border border-foreground/15 text-foreground/60 hover:border-foreground/30"
    }`;
  const arrow =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-foreground/15 text-foreground/60 disabled:opacity-30";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex gap-1.5">
        <button type="button" className={pill(period.kind === "all")} aria-pressed={period.kind === "all"} onClick={() => onChange({ kind: "all" })}>
          Total
        </button>
        <button
          type="button"
          className={pill(period.kind === "month")}
          aria-pressed={period.kind === "month"}
          onClick={() => period.kind !== "month" && setMonth(currentKey)}
        >
          Por mes
        </button>
        <button
          type="button"
          className={pill(period.kind === "range")}
          aria-pressed={period.kind === "range"}
          onClick={() => onChange(initialInvoicingRange(period, new Date()))}
        >
          Personalizado
        </button>
      </div>
      {month !== null && (
        <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
          <button
            type="button"
            className={arrow}
            disabled={!older}
            onClick={() => older && setMonth(older.key)}
            aria-label="Mes anterior"
          >
            ‹
          </button>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-lg border border-foreground/15 bg-background px-2 text-sm sm:w-52 sm:flex-none"
            aria-label="Mes"
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={arrow}
            disabled={!newer}
            onClick={() => newer && setMonth(newer.key)}
            aria-label="Mes siguiente"
          >
            ›
          </button>
        </div>
      )}
      {period.kind === "range" && (
        <div className="grid w-full grid-cols-2 gap-2 sm:max-w-sm">
          <DateField
            id={`${idPrefix}_from`}
            label="Desde"
            value={period.from}
            onChange={(from) => onChange({ ...period, from })}
          />
          <DateField id={`${idPrefix}_to`} label="Hasta" value={period.to} onChange={(to) => onChange({ ...period, to })} />
        </div>
      )}
    </div>
  );
}
