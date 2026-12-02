"use client";

import { useState, useTransition } from "react";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { formatDateKey } from "@/lib/competitor-prices/manual";
import { QuoteDetailsForm } from "../quote-fields";
import { deleteCompetitorStockout } from "../actions";

export type StockoutView = {
  id: string;
  categoryLabel: string | null;
  /** "YYYY-MM-DD". */
  pickupDate: string;
  returnDate: string;
  days: number;
  carLabel: string | null;
  note: string | null;
  location: string | null;
  quoteUrl: string | null;
  quotedAt: Date;
  createdByName: string;
};

/** v135: los "Sin disponibilidad" cargados para un competidor (los más recientes), para corregirlos o borrarlos. */
export function CompetitorStockouts({ stockouts }: { stockouts: StockoutView[] }) {
  if (stockouts.length === 0) return null;
  return (
    <details className="border-t border-foreground/10">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-foreground/70 hover:text-foreground">
        Sin disponibilidad cargada ({stockouts.length})
      </summary>
      <ul className="flex flex-col divide-y divide-foreground/5 px-4 pb-3">
        {stockouts.map((s) => (
          <StockoutItem key={s.id} stockout={s} />
        ))}
      </ul>
    </details>
  );
}

function StockoutItem({ stockout: s }: { stockout: StockoutView }) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <li className="flex flex-col gap-2 py-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {s.categoryLabel ?? "Sin categoría"}
            {s.carLabel ? <span className="font-normal text-foreground/60"> · {s.carLabel}</span> : null}
          </p>
          <p className="text-xs text-foreground/60">
            {formatDateKey(s.pickupDate, true)} → {formatDateKey(s.returnDate, true)} · {s.days}{" "}
            {s.days === 1 ? "día" : "días"}
            {s.location ? ` · ${s.location}` : ""}
          </p>
          <p className="text-xs text-foreground/50" title={formatDateTime(s.quotedAt)}>
            Cotizado {formatDate(s.quotedAt)} · {s.createdByName}
          </p>
          {s.note ? <p className="whitespace-pre-wrap break-words text-xs text-foreground/60">{s.note}</p> : null}
          {s.quoteUrl ? (
            <a href={s.quoteUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium underline">
              Ver cotización →
            </a>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="rounded-md px-2 py-1 text-xs text-foreground/70 hover:bg-foreground/5"
          >
            {editing ? "Cerrar" : "Corregir"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => startTransition(async () => void (await deleteCompetitorStockout(s.id)))}
            className="rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-500/10 disabled:opacity-50"
          >
            Borrar
          </button>
        </div>
      </div>
      {editing ? (
        <div className="rounded-lg border border-foreground/10 p-3">
          <QuoteDetailsForm
            kind="stockout"
            id={s.id}
            initial={{ note: s.note, location: s.location, quoteUrl: s.quoteUrl }}
          />
        </div>
      ) : null}
    </li>
  );
}
