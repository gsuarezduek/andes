"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatArs } from "@/lib/contract";
import { APP_TIME_ZONE } from "@/lib/datetime";
import {
  CATEGORY_LABELS,
  parseUsdPrice,
  priceWarnings,
  usdToArs,
  type ModelUsdPrices,
  type PriceCategory,
} from "@/lib/usd-pricing/core";
import { saveModelPricesAction } from "./actions";
import { CATEGORY_SWATCH } from "./category-style";

export type ModelPricesRow = {
  wpCarId: number;
  name: string;
  units: number;
  prices: ModelUsdPrices;
  /** Precio de 1 día sin temporada que cobra hoy la web (pesos). */
  webBase: number | null;
  updatedByName: string | null;
  updatedAt: string | null;
};

/** Orden en la tarjeta: alta arriba, baja abajo; base a la izquierda. */
const GRID: PriceCategory[] = ["highBase", "highSpecial", "lowBase", "lowSpecial"];

/** Los cuatro precios en dólares de cada modelo (v267). */
export function ModelPrices({ rows, rate }: { rows: ModelPricesRow[]; rate: number | null }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {rows.map((r) => (
        // key con los precios guardados: al guardar, el formulario arranca de nuevo desde lo de la base.
        <ModelCard key={`${r.wpCarId}:${GRID.map((c) => r.prices[c] ?? "").join(",")}`} row={r} rate={rate} />
      ))}
    </div>
  );
}

function ModelCard({ row, rate }: { row: ModelPricesRow; rate: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const initial = Object.fromEntries(GRID.map((c) => [c, row.prices[c]?.toString() ?? ""])) as Record<PriceCategory, string>;
  const [values, setValues] = useState(initial);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const parsed = {} as ModelUsdPrices;
  let invalid: string | null = null;
  for (const c of GRID) {
    const p = parseUsdPrice(values[c]);
    if ("error" in p) {
      invalid ??= p.error;
      parsed[c] = null;
    } else parsed[c] = p.value;
  }
  const dirty = GRID.some((c) => values[c].trim() !== initial[c]);
  const warnings = priceWarnings(parsed);
  const webUsd = row.webBase != null && rate ? Math.round(row.webBase / rate) : null;

  function save() {
    setMessage(null);
    start(async () => {
      const res = await saveModelPricesAction(row.wpCarId, values);
      if (res.error) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "ok", text: res.changed ? "Guardado." : "No había cambios." });
        router.refresh();
      }
    });
  }

  return (
    <form
      // Ancla del link «Cambiar en Tarifas» de la ficha del auto (v292).
      id={`model-${row.wpCarId}`}
      className="flex scroll-mt-24 flex-col gap-3 rounded-xl border border-foreground/10 p-3 target:border-foreground/50"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-col">
        <span className="font-semibold">{row.name}</span>
        <span className="text-xs text-foreground/55">
          {row.units} {row.units === 1 ? "unidad" : "unidades"}
          {row.webBase != null && (
            <>
              {" · "}hoy en la web {formatArs(row.webBase)} sin temporada
              {webUsd != null && ` (≈ US$ ${webUsd.toLocaleString("es-AR")})`}
            </>
          )}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {GRID.map((c) => {
          const ars = usdToArs(parsed[c], rate);
          return (
            <label key={c} className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground/70">
                <span className={`inline-block size-2.5 rounded-sm ${CATEGORY_SWATCH[c]}`} aria-hidden />
                {CATEGORY_LABELS[c]}
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-foreground/50">
                  US$
                </span>
                <input
                  inputMode="numeric"
                  value={values[c]}
                  onChange={(e) => setValues((v) => ({ ...v, [c]: e.target.value }))}
                  aria-label={`${row.name}: ${CATEGORY_LABELS[c]} en dólares`}
                  className="h-11 w-full rounded-lg border border-foreground/15 bg-transparent pl-12 pr-2 text-base tabular-nums outline-none focus:border-foreground/40"
                />
              </div>
              <span className="text-xs tabular-nums text-foreground/55">{ars != null ? formatArs(ars) : " "}</span>
            </label>
          );
        })}
      </div>

      {invalid && <p className="text-xs text-red-700 dark:text-red-400">{invalid}</p>}
      {!invalid && warnings.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{warnings.join(" · ")}</p>
      )}
      {message && (
        <p className={`text-xs ${message.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
          {message.text}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-foreground/45">
          {row.updatedByName && row.updatedAt
            ? `Último cambio: ${row.updatedByName}, ${new Date(row.updatedAt).toLocaleDateString("es-AR", { timeZone: APP_TIME_ZONE })}`
            : "Sin precios cargados"}
        </span>
        <button
          type="submit"
          disabled={pending || !dirty || invalid != null}
          className="rounded-lg bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-40"
        >
          {pending ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </form>
  );
}
