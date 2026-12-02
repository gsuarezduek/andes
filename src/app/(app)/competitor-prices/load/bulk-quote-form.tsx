"use client";

import { useRef, useState, useTransition } from "react";
import type { Currency } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { DateField, FormError, SelectField, TextField } from "@/components/ui/fields";
import { quotePreview } from "../quote-fields";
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
export function BulkQuoteForm({ options }: { options: BulkOptions }) {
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
