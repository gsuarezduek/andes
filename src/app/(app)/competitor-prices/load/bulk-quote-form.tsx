"use client";

import { useRef, useState, useTransition } from "react";
import type { Currency } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { DateField, FormError, SelectField, TextField } from "@/components/ui/fields";
import { quotePreview } from "../quote-fields";
import { formatDate } from "@/lib/datetime";
import { formatDateKey } from "@/lib/competitor-prices/manual";
import { rangeLabel } from "@/lib/competitor-prices/alert-rules";
import type { QualityItem, QualityView } from "@/lib/competitor-prices/quality";
import { saveCompetitorQuotes } from "../actions";
import {
  DEFAULT_QUOTE_LOCATION,
  type BulkQuoteRow,
  type QuoteAvailability,
} from "@/lib/competitor-prices/quote-input";

export type BulkOptions = {
  competitors: { id: string; name: string }[];
  categories: { id: string; label: string }[];
  /** Autos ya cargados por competidor (para sugerirlos y completar su categoría). */
  carsByCompetitor: Record<string, { label: string; categoryId: string | null }[]>;
};

type Row = Required<BulkQuoteRow> & { key: number };

function emptyRow(key: number, from?: Row): Row {
  return {
    key,
    availability: "available",
    competitorId: from?.competitorId ?? "",
    categoryId: "",
    label: "",
    quotedModel: "",
    pickupDate: from?.pickupDate ?? "",
    returnDate: from?.returnDate ?? "",
    total: "",
    currency: from?.currency ?? "ars",
    quoteUrl: "",
    location: from?.location ?? DEFAULT_QUOTE_LOCATION,
    note: "",
  };
}

/** Tope de filas por envío (el servidor rechaza más de 100). */
const MAX_ROWS = 100;

function isBlank(r: Row): boolean {
  return !r.competitorId && !r.categoryId && !r.label.trim() && !r.total.trim();
}

const AVAILABILITY_OPTIONS: { value: QuoteAvailability; label: string }[] = [
  { value: "available", label: "Disponible" },
  { value: "limited", label: "Limitada" },
  { value: "unavailable", label: "Sin disponibilidad" },
];

/**
 * Carga de varias cotizaciones de una vez. Formulario controlado (lo tipeado
 * sobrevive a un error): si una fila tiene un problema no se guarda ninguna y
 * se marca cuál. Una fila nueva copia competidor, fechas, moneda y lugar de la
 * anterior — lo habitual es cotizar varios autos del mismo sitio y fechas.
 * v135: cada fila dice si había autos; "Sin disponibilidad" no lleva precio.
 */
export function BulkQuoteForm({
  options,
  quality,
}: {
  options: BulkOptions;
  quality?: { views: QualityView[]; staleDays: number };
}) {
  const nextKey = useRef(1);
  const [rows, setRows] = useState<Row[]>(() => [emptyRow(0)]);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ prices: number; stockouts: number } | null>(null);
  const [pending, startTransition] = useTransition();

  function update(key: number, patch: Partial<Row>) {
    setSaved(null);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function changeLabel(row: Row, label: string) {
    // Un auto que ya existe trae su categoría (si la fila todavía no tiene una).
    const known = options.carsByCompetitor[row.competitorId]?.find(
      (c) => c.label.toLowerCase() === label.trim().toLowerCase(),
    );
    update(row.key, { label, ...(known?.categoryId && !row.categoryId ? { categoryId: known.categoryId } : {}) });
  }

  function addRow(from?: Row) {
    const key = nextKey.current++;
    setRows((rs) => [...rs, from ? { ...from, key } : emptyRow(key, rs[rs.length - 1])]);
  }

  /** v140: una fila por faltante (competidor, categoría y fechas de la vista ya puestos). */
  function addMissing(items: { item: QualityItem; view: QualityView }[]) {
    setSaved(null);
    setRows((rs) => {
      const keep = rs.length === 1 && isBlank(rs[0]) ? [] : rs;
      const room = Math.max(0, MAX_ROWS - keep.length);
      const added = items.slice(0, room).map(({ item, view }) => ({
        ...emptyRow(nextKey.current++, keep[keep.length - 1]),
        competitorId: item.competitorId,
        categoryId: item.categoryId,
        pickupDate: view.pickupKey,
        returnDate: view.returnKey,
      }));
      return [...keep, ...added];
    });
  }

  /** Sin auto ni precio y sin marcar "Sin disponibilidad" (típico después de "Agregar filas para los faltantes"). */
  const isUnfilled = (r: Row) => r.availability !== "unavailable" && !r.label.trim() && !r.total.trim();
  const unfilled = rows.filter(isUnfilled).length;
  function removeUnfilled() {
    setRowErrors({});
    setError(null);
    setRows((rs) => {
      const kept = rs.filter((r) => !isUnfilled(r));
      return kept.length > 0 ? kept : [emptyRow(nextKey.current++)];
    });
  }

  function removeRow(key: number) {
    // Los errores van por posición: al quitar una fila quedarían corridos.
    setRowErrors({});
    setError(null);
    setRows((rs) => (rs.length === 1 ? [emptyRow(nextKey.current++)] : rs.filter((r) => r.key !== key)));
  }

  function save() {
    setError(null);
    setRowErrors({});
    setSaved(null);
    startTransition(async () => {
      const result = await saveCompetitorQuotes(
        rows.map((r) => ({
          availability: r.availability,
          competitorId: r.competitorId,
          categoryId: r.categoryId,
          label: r.label,
          quotedModel: r.quotedModel,
          pickupDate: r.pickupDate,
          returnDate: r.returnDate,
          total: r.total,
          currency: r.currency,
          quoteUrl: r.quoteUrl,
          location: r.location,
          note: r.note,
        })),
      );
      if ("error" in result) {
        setError(result.error);
        setRowErrors(result.rowErrors ?? {});
        return;
      }
      setSaved({ prices: result.saved, stockouts: result.stockouts });
      const last = rows[rows.length - 1];
      setRows([emptyRow(nextKey.current++, last)]);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {quality ? <QualityPanel quality={quality} onAdd={addMissing} /> : null}
      {Object.entries(options.carsByCompetitor).map(([competitorId, cars]) => (
        <datalist key={competitorId} id={`cars-${competitorId}`}>
          {cars.map((c) => (
            <option key={c.label} value={c.label} />
          ))}
        </datalist>
      ))}

      {rows.map((row, i) => {
        const noStock = row.availability === "unavailable";
        const preview = noStock
          ? quotePreview(row.pickupDate, row.returnDate, "", "ars")
          : quotePreview(row.pickupDate, row.returnDate, row.total, row.currency as Currency);
        const rowError = rowErrors[i];
        return (
          <section
            key={row.key}
            className={`flex flex-col gap-3 rounded-xl border p-4 ${rowError ? "border-red-500/50" : "border-foreground/10"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Fila {i + 1}</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => addRow(row)}
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium text-foreground/70 hover:bg-foreground/5"
                >
                  Duplicar
                </button>
                <button
                  type="button"
                  onClick={() => removeRow(row.key)}
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/10"
                >
                  Quitar
                </button>
              </div>
            </div>

            <div role="radiogroup" aria-label="Disponibilidad" className="grid grid-cols-3 gap-1 rounded-lg bg-foreground/5 p-1">
              {AVAILABILITY_OPTIONS.map((o) => {
                const selected = row.availability === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => update(row.key, { availability: o.value })}
                    className={`rounded-md px-2 py-2 text-xs font-medium ${
                      selected
                        ? o.value === "unavailable"
                          ? "bg-red-600 text-white"
                          : o.value === "limited"
                            ? "bg-amber-500 text-white"
                            : "bg-background text-foreground shadow-sm"
                        : "text-foreground/60"
                    }`}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <SelectField
                id={`r${row.key}-competitor`}
                label="Competidor"
                value={row.competitorId}
                onChange={(e) => update(row.key, { competitorId: e.target.value })}
              >
                <option value="">Elegir…</option>
                {options.competitors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                id={`r${row.key}-category`}
                label="Categoría"
                value={row.categoryId}
                onChange={(e) => update(row.key, { categoryId: e.target.value })}
              >
                <option value="">{noStock ? "Elegir…" : "Sin categoría"}</option>
                {options.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </SelectField>
              <div className="col-span-2">
                <TextField
                  id={`r${row.key}-label`}
                  label={noStock ? "Auto que buscaste (opcional)" : "Auto"}
                  placeholder="Ej. Fiat Cronos 1.3"
                  list={row.competitorId ? `cars-${row.competitorId}` : undefined}
                  autoComplete="off"
                  value={row.label}
                  onChange={(e) => changeLabel(row, e.target.value)}
                />
              </div>
              {noStock ? null : (
                <div className="col-span-2 sm:col-span-4">
                  <TextField
                    id={`r${row.key}-model`}
                    label="Modelo cotizado (si era otro)"
                    placeholder="Ej. Corolla Cross en lugar de Kicks"
                    autoComplete="off"
                    value={row.quotedModel}
                    onChange={(e) => update(row.key, { quotedModel: e.target.value })}
                  />
                </div>
              )}
              <DateField
                id={`r${row.key}-pickup`}
                label="Retiro"
                value={row.pickupDate}
                onChange={(v) => update(row.key, { pickupDate: v })}
              />
              <DateField
                id={`r${row.key}-return`}
                label="Devolución"
                value={row.returnDate}
                onChange={(v) => update(row.key, { returnDate: v })}
              />
              {noStock ? null : (
                <>
                  <TextField
                    id={`r${row.key}-total`}
                    label="Precio total"
                    inputMode="decimal"
                    placeholder="Ej. 246.333"
                    value={row.total}
                    onChange={(e) => update(row.key, { total: e.target.value })}
                  />
                  <SelectField
                    id={`r${row.key}-currency`}
                    label="Moneda"
                    value={row.currency}
                    onChange={(e) => update(row.key, { currency: e.target.value })}
                  >
                    <option value="ars">$ pesos</option>
                    <option value="usd">US$ dólares</option>
                  </SelectField>
                </>
              )}
              <div className="col-span-2">
                <TextField
                  id={`r${row.key}-location`}
                  label="Lugar"
                  placeholder={DEFAULT_QUOTE_LOCATION}
                  value={row.location}
                  onChange={(e) => update(row.key, { location: e.target.value })}
                />
              </div>
              <div className="col-span-2">
                <TextField
                  id={`r${row.key}-url`}
                  label="Link de la cotización (opcional)"
                  type="url"
                  placeholder="https://…"
                  value={row.quoteUrl}
                  onChange={(e) => update(row.key, { quoteUrl: e.target.value })}
                />
              </div>
              <div className="col-span-2 sm:col-span-4">
                <TextField
                  id={`r${row.key}-note`}
                  label="Nota (opcional)"
                  placeholder="Ej. prepago, seguro incluido"
                  value={row.note}
                  onChange={(e) => update(row.key, { note: e.target.value })}
                />
              </div>
            </div>

            {preview ? (
              <p className="text-sm text-foreground/70">
                {preview}
                {noStock ? " · sin autos de esta categoría" : ""}
              </p>
            ) : null}
            {rowError ? <p className="text-sm font-medium text-red-600 dark:text-red-400">{rowError}</p> : null}
          </section>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={() => addRow()}>
          + Otra fila
        </Button>
        {unfilled > 0 && rows.length > 1 ? (
          <Button type="button" variant="secondary" onClick={removeUnfilled}>
            Quitar {unfilled === 1 ? "la fila" : `${unfilled} filas`} sin completar
          </Button>
        ) : null}
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? "Guardando…" : rows.length === 1 ? "Guardar" : `Guardar ${rows.length} filas`}
        </Button>
      </div>
      <FormError>{error}</FormError>
      {saved != null ? (
        <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
          {savedText(saved)} Ya se ven en la comparación.
        </p>
      ) : null}
    </div>
  );
}

function savedText(saved: { prices: number; stockouts: number }): string {
  const parts: string[] = [];
  if (saved.prices > 0) parts.push(saved.prices === 1 ? "1 precio" : `${saved.prices} precios`);
  if (saved.stockouts > 0) parts.push(`${saved.stockouts} sin disponibilidad`);
  return `Se guardó: ${parts.join(" y ")}.`;
}

/**
 * v140 (mejora 8): qué falta cotizar en cada vista. Faltante = sin precio ni
 * "sin disponibilidad" cotizado en los últimos días vigentes. Los botones
 * suman al formulario una fila por faltante, lista para completar.
 */
function QualityPanel({
  quality,
  onAdd,
}: {
  quality: { views: QualityView[]; staleDays: number };
  onAdd: (items: { item: QualityItem; view: QualityView }[]) => void;
}) {
  const all = quality.views.flatMap((view) => view.missing.map((item) => ({ item, view })));
  if (quality.views.every((v) => v.total === 0)) return null;
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Calidad de la carga</h2>
        {all.length > 0 ? (
          <button
            type="button"
            onClick={() => onAdd(all)}
            className="text-xs font-medium text-foreground/70 underline hover:text-foreground"
          >
            {all.length > MAX_ROWS
              ? `Agregar filas para los primeros ${MAX_ROWS} faltantes (de ${all.length})`
              : `Agregar filas para los ${all.length} faltantes`}
          </button>
        ) : null}
      </div>
      <p className="text-xs text-foreground/50">
        Por competidor activo y categoría: falta si no hay precio ni &quot;Sin disponibilidad&quot; cotizado en los últimos{" "}
        {quality.staleDays} días para esa vista.
      </p>
      <ul className="flex flex-col gap-2">
        {quality.views.map((v) => (
          <li key={v.offsetDays} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <span className="font-medium">{rangeLabel(v.offsetDays)}</span>{" "}
                <span className="text-foreground/50">
                  (retiro {formatDateKey(v.pickupKey, true)}): {v.total - v.counts.missing} de {v.total}
                </span>{" "}
                {v.counts.missing === 0 ? (
                  <span className="text-emerald-700 dark:text-emerald-400">✓ completa</span>
                ) : (
                  <span className="text-red-700 dark:text-red-400">faltan {v.counts.missing}</span>
                )}
              </span>
              {v.counts.missing > 0 ? (
                <button
                  type="button"
                  onClick={() => onAdd(v.missing.map((item) => ({ item, view: v })))}
                  className="text-xs font-medium text-foreground/70 hover:underline"
                >
                  + Agregar {v.counts.missing === 1 ? "la fila" : `${v.counts.missing} filas`}
                </button>
              ) : null}
            </div>
            {v.counts.missing > 0 ? (
              <details open={v.counts.missing <= 8} className="group">
                <summary className="cursor-pointer list-none text-xs text-foreground/60 hover:text-foreground">
                  <span className="group-open:hidden">Ver cuáles ▸</span>
                  <span className="hidden group-open:inline">Ocultar ▾</span>
                </summary>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {v.missing.map((m) => (
                    <span
                      key={`${m.competitorId}-${m.categoryId}`}
                      className="rounded-md bg-red-500/10 px-2 py-0.5 text-xs text-red-800 dark:text-red-300"
                    >
                      {m.competitorName} · {m.categoryLabel}
                      {m.lastQuotedAt ? (
                        <span className="text-red-800/60 dark:text-red-300/60">
                          {" "}
                          (último {formatDate(m.lastQuotedAt).slice(0, 5)})
                        </span>
                      ) : null}
                    </span>
                  ))}
                </div>
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
