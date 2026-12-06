"use client";

import { useState } from "react";
import type { LongRentalTier } from "@/lib/long-rental-discount";

type Row = { overDays: string; percent: string };

/**
 * Tramos de descuento por alquiler largo dentro del formulario de
 * Condiciones (uncontrolled): viajan como JSON en un input oculto
 * `longRentalTiers`, que `saveConditions` valida con `parseLongRentalTiers`.
 */
export function LongRentalTiersField({ initial }: { initial: LongRentalTier[] }) {
  const [rows, setRows] = useState<Row[]>(initial.map((t) => ({ overDays: String(t.overDays), percent: String(t.percent) })));
  const value = JSON.stringify(
    rows
      .filter((r) => r.overDays.trim() && r.percent.trim())
      .map((r) => ({ overDays: Number(r.overDays), percent: Number(r.percent.replace(",", ".")) })),
  );
  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const inputClass =
    "w-16 rounded-lg border border-foreground/15 bg-transparent px-2 py-1.5 text-base tabular-nums outline-none focus:border-foreground/40";

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name="longRentalTiers" value={value} />
      {rows.length === 0 ? <p className="text-sm text-foreground/50">Sin descuento por alquiler largo.</p> : null}
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
          <span>Más de</span>
          <input
            aria-label="Días"
            inputMode="numeric"
            className={inputClass}
            value={r.overDays}
            onChange={(e) => update(i, { overDays: e.target.value.replace(/\D/g, "") })}
          />
          <span>días →</span>
          <input
            aria-label="Porcentaje de descuento"
            inputMode="decimal"
            className={inputClass}
            value={r.percent}
            onChange={(e) => update(i, { percent: e.target.value.replace(/[^\d.,]/g, "") })}
          />
          <span>%</span>
          <button
            type="button"
            onClick={() => setRows(rows.filter((_, idx) => idx !== i))}
            className="ml-auto text-xs text-foreground/40 hover:text-red-600"
          >
            Sacar
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows([...rows, { overDays: "", percent: "" }])}
        className="self-start text-sm font-medium text-foreground/70 hover:text-foreground"
      >
        + Agregar tramo
      </button>
    </div>
  );
}
