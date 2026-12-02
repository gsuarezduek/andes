"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatMoney, formatArs } from "@/lib/contract";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { Modal } from "@/components/ui/modal";
import { Row } from "@/components/ui/row";
import { priceCheckStatusDisplay } from "@/lib/competitor-prices/display";
import type { ComparisonData, ComparisonCell } from "@/lib/competitor-prices/comparison";
import { QuoteDetailsForm } from "./quote-fields";
import { deleteCompetitorStockout } from "./actions";

/** Celda abierta; la celda se lee de `data` (no se copia) para ver lo corregido apenas se guarda. */
type Detail = { competitorId: string; competitorName: string; categoryId: string; categoryLabel: string };

/** Alertas abiertas por categoría en la vista (v136). */
export type AlertMarks = Record<string, { count: number; hasNew: boolean; competitorIds: string[] }>;

/** "2026-12-08" → "08/12/2026". */
function fullKey(key: string): string {
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
}

/** Tabla Categoría × Competidor (precio por día). Cada celda muestra la
 *  fecha de la cotización y avisa si quedó vieja; click abre el detalle
 *  (fechas del alquiler, total, días, link) en un modal. La columna
 *  Categoría queda fija al scrollear de costado. */
export function ComparisonTable({
  data,
  alertMarks = {},
  focusCategoryId = null,
}: {
  data: ComparisonData;
  alertMarks?: AlertMarks;
  focusCategoryId?: string | null;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const cell: ComparisonCell | undefined = detail
    ? data.rows.find((r) => r.categoryId === detail.categoryId)?.cells[detail.competitorId]
    : undefined;
  const noStock = cell?.availability === "unavailable";

  function open(d: Detail) {
    setEditing(false);
    setDetail(d);
  }

  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-foreground/10">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-foreground/10 text-left text-xs uppercase tracking-wide text-foreground/50">
              <th className="sticky left-0 z-10 w-28 min-w-28 bg-background px-3 py-2">Categoría</th>
              <th className="whitespace-nowrap px-4 py-2 text-right">Nosotros</th>
              {data.competitors.map((c) => (
                <th key={c.id} className="whitespace-nowrap px-4 py-2 text-right">
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => {
              const marks = alertMarks[row.categoryId];
              const focused = row.categoryId === focusCategoryId;
              return (
              <tr
                key={row.categoryId}
                id={`cat-${row.categoryId}`}
                className={`scroll-mt-24 border-b border-foreground/5 last:border-0 ${focused ? "bg-amber-500/10" : ""}`}
              >
                <td
                  className={`sticky left-0 z-10 w-28 min-w-28 px-3 py-3 font-medium shadow-[1px_0_0_0_rgb(0_0_0/0.06)] ${focused ? "bg-amber-50 dark:bg-amber-950" : "bg-background"}`}
                >
                  {row.categoryLabel}
                  {marks ? (
                    <Link
                      href={`/competitor-prices/alerts?category=${row.categoryId}&offset=${data.offsetDays}`}
                      className={`mt-0.5 block text-xs font-medium hover:underline ${marks.hasNew ? "text-red-600 dark:text-red-400" : "text-foreground/60"}`}
                    >
                      🔔 {marks.count} {marks.count === 1 ? "alerta" : "alertas"}
                    </Link>
                  ) : null}
                  {row.deltaPercent != null ? (
                    <span
                      className={`block text-xs font-normal ${row.deltaPercent > 0 ? "text-red-600" : "text-emerald-600"}`}
                    >
                      {row.deltaPercent > 0 ? "+" : ""}
                      {row.deltaPercent.toFixed(0)}% vs. competencia
                    </span>
                  ) : null}
                  {row.hasUsd ? (
                    <span className="block text-[11px] font-normal text-foreground/50">% sin los precios en US$</span>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                  {row.ourPrice != null ? formatArs(row.ourPrice) : "—"}
                  {row.occupancy ? (
                    <span
                      className="block text-xs text-foreground/50"
                      title={`Ocupación propia ${row.occupancy.pct}% del ${row.occupancy.fromKey.slice(8)}/${row.occupancy.fromKey.slice(5, 7)} al ${row.occupancy.toKey.slice(8)}/${row.occupancy.toKey.slice(5, 7)}`}
                    >
                      {row.occupancy.free} de {row.occupancy.total} libres
                    </span>
                  ) : null}
                </td>
                {data.competitors.map((c) => {
                  const cell = row.cells[c.id];
                  if (!cell) {
                    return (
                      <td key={c.id} className="px-4 py-3 text-right text-foreground/30">
                        —
                      </td>
                    );
                  }
                  const unavailable = cell.availability === "unavailable";
                  const title = [
                    unavailable ? "Sin disponibilidad" : null,
                    cell.availability === "limited" ? "Disponibilidad limitada" : null,
                    cell.quotedModel ? `Cotizado como ${cell.quotedModel}` : null,
                    cell.stale ? `Cotizado hace más de ${data.staleDays} días` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <td
                      key={c.id}
                      className={`whitespace-nowrap px-4 py-3 text-right ${marks?.competitorIds.includes(c.id) ? "shadow-[inset_0_0_0_2px_rgb(239_68_68/0.5)]" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          open({
                            competitorId: c.id,
                            competitorName: c.name,
                            categoryId: row.categoryId,
                            categoryLabel: row.categoryLabel,
                          })
                        }
                        className={`inline-flex flex-col items-end tabular-nums hover:underline ${cell.stale ? "text-foreground/40" : ""}`}
                        title={title || undefined}
                      >
                        {unavailable ? (
                          <span className={`font-medium ${cell.stale ? "" : "text-red-700 dark:text-red-400"}`}>Sin disp.</span>
                        ) : (
                          <span className="font-medium">
                            {cell.price != null ? formatMoney(cell.price, cell.currency ?? "ars") : "—"}
                            {cell.quotedModel ? <span className="text-foreground/40">*</span> : null}
                          </span>
                        )}
                        {cell.availability === "limited" ? (
                          <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Disp. limitada</span>
                        ) : null}
                        <span className={`text-xs ${cell.stale ? "text-amber-600 dark:text-amber-400" : "text-foreground/50"}`}>
                          {cell.stale ? "⏱ " : ""}
                          {formatDate(cell.checkedAt).slice(0, 5)}
                          {cell.sourceUrl ? " · 🔗" : ""}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
              );
            })}
            {data.rows.length === 0 ? (
              <tr>
                <td colSpan={2 + data.competitors.length} className="px-4 py-6 text-center text-sm text-foreground/50">
                  No hay categorías configuradas todavía — creálas en Categorías.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <Modal
        open={detail != null && cell != null}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.competitorName} — ${detail.categoryLabel}` : undefined}
      >
        {cell ? (
          <div className="flex flex-col divide-y divide-foreground/10">
            {noStock ? (
              <p className="py-2 text-sm font-medium text-red-700 dark:text-red-400">
                Sin disponibilidad: no tenían autos de esta categoría para esas fechas.
              </p>
            ) : null}
            {cell.carLabel ? <Row label={noStock ? "Auto buscado" : "Auto"} value={cell.carLabel} /> : null}
            {cell.quotedModel ? <Row label="Modelo cotizado" value={cell.quotedModel} /> : null}
            {noStock ? null : (
              <Row
                label="Precio por día"
                value={cell.price != null ? formatMoney(cell.price, cell.currency ?? "ars") : "—"}
              />
            )}
            {cell.availability === "limited" ? (
              <p className="py-2 text-sm text-amber-700 dark:text-amber-400">Disponibilidad limitada (quedaban pocos autos).</p>
            ) : null}
            {cell.totalPrice != null ? (
              <Row
                label="Total"
                value={`${formatMoney(cell.totalPrice, cell.currency ?? "ars")}${cell.days ? ` (${cell.days} ${cell.days === 1 ? "día" : "días"})` : ""}`}
              />
            ) : null}
            {cell.pickupDate ? (
              <Row
                label="Alquiler"
                value={`${fullKey(cell.pickupDate)}${cell.returnDate ? ` → ${fullKey(cell.returnDate)}` : ""}`}
              />
            ) : (
              <Row label="Alquiler" value="Sin fechas (solo cuenta en Hoy)" />
            )}
            {cell.location ? <Row label="Lugar" value={cell.location} /> : null}
            <Row
              label={cell.source === "manual" ? "Cotizado" : "Consultado"}
              value={`${formatDateTime(cell.checkedAt)}${cell.createdByName ? ` · ${cell.createdByName}` : ""}`}
            />
            {cell.stale ? (
              <p className="py-2 text-sm text-amber-700 dark:text-amber-400">
                Dato viejo: se cotizó hace más de {data.staleDays} días.
              </p>
            ) : null}
            {cell.source === "auto" ? (
              <Row label="Estado" value={priceCheckStatusDisplay(cell.status).label} />
            ) : null}
            {cell.note ? (
              <div className="py-2 text-sm">
                <p className="text-foreground/60">Nota</p>
                <p className="whitespace-pre-wrap break-words">{cell.note}</p>
              </div>
            ) : null}
            {cell.sourceUrl ? (
              <a
                href={cell.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="py-3 text-sm font-medium text-foreground underline"
              >
                Ver cotización →
              </a>
            ) : null}
            {cell.source === "manual" && cell.recordId ? (
              <div className="flex flex-col gap-3 pt-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    className="text-sm font-medium text-foreground/70 hover:underline"
                  >
                    {editing ? "Cerrar" : "Corregir nota, lugar o link"}
                  </button>
                  {noStock ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          await deleteCompetitorStockout(cell.recordId as string);
                          setDetail(null);
                        })
                      }
                      className="text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
                    >
                      {pending ? "Borrando…" : "Borrar este registro"}
                    </button>
                  ) : null}
                </div>
                {editing ? (
                  <QuoteDetailsForm
                    kind={noStock ? "stockout" : "price"}
                    id={cell.recordId}
                    initial={{
                      note: cell.note,
                      location: cell.location,
                      quoteUrl: cell.sourceUrl,
                      ...(noStock
                        ? {}
                        : { quotedModel: cell.quotedModel, availability: cell.availability === "limited" ? "limited" : "available" }),
                    }}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
