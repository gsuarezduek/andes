"use client";

import { useState } from "react";
import { formatMoney, formatArs } from "@/lib/contract";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { Modal } from "@/components/ui/modal";
import { Row } from "@/components/ui/row";
import { priceCheckStatusDisplay } from "@/lib/competitor-prices/display";
import type { ComparisonData, ComparisonCell } from "@/lib/competitor-prices/comparison";

type Detail = { competitorName: string; categoryLabel: string; cell: ComparisonCell };

/** "2026-12-08" → "08/12/2026". */
function fullKey(key: string): string {
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
}

/** Tabla Categoría × Competidor (precio por día). Cada celda muestra la
 *  fecha de la cotización y avisa si quedó vieja; click abre el detalle
 *  (fechas del alquiler, total, días, link) en un modal. La columna
 *  Categoría queda fija al scrollear de costado. */
export function ComparisonTable({ data }: { data: ComparisonData }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const cell = detail?.cell;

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
            {data.rows.map((row) => (
              <tr key={row.categoryId} className="border-b border-foreground/5 last:border-0">
                <td className="sticky left-0 z-10 w-28 min-w-28 bg-background px-3 py-3 font-medium shadow-[1px_0_0_0_rgb(0_0_0/0.06)]">
                  {row.categoryLabel}
                  {row.deltaPercent != null ? (
                    <span
                      className={`block text-xs font-normal ${row.deltaPercent > 0 ? "text-red-600" : "text-emerald-600"}`}
                    >
                      {row.deltaPercent > 0 ? "+" : ""}
                      {row.deltaPercent.toFixed(0)}% vs. competencia
                    </span>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                  {row.ourPrice != null ? formatArs(row.ourPrice) : "—"}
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
                  return (
                    <td key={c.id} className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setDetail({ competitorName: c.name, categoryLabel: row.categoryLabel, cell })}
                        className={`inline-flex flex-col items-end tabular-nums hover:underline ${cell.stale ? "text-foreground/40" : ""}`}
                        title={cell.stale ? `Cotizado hace más de ${data.staleDays} días` : undefined}
                      >
                        <span className="font-medium">
                          {cell.price != null ? formatMoney(cell.price, cell.currency ?? "ars") : "—"}
                        </span>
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
            ))}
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
        open={detail != null}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.competitorName} — ${detail.categoryLabel}` : undefined}
      >
        {cell ? (
          <div className="flex flex-col divide-y divide-foreground/10">
            {cell.carLabel ? <Row label="Auto" value={cell.carLabel} /> : null}
            <Row
              label="Precio por día"
              value={cell.price != null ? formatMoney(cell.price, cell.currency ?? "ars") : "—"}
            />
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
            <Row
              label={cell.source === "manual" ? "Cotizado" : "Consultado"}
              value={`${formatDateTime(cell.checkedAt)}${cell.createdByName ? ` · ${cell.createdByName}` : ""}`}
            />
            {cell.stale ? (
              <p className="py-2 text-sm text-amber-700 dark:text-amber-400">
                Precio viejo: se cotizó hace más de {data.staleDays} días.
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
                className="pt-3 text-sm font-medium text-foreground underline"
              >
                Ver cotización →
              </a>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
