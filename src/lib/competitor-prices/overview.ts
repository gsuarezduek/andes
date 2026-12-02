import { formatDateInput } from "@/lib/datetime";
import { buildComparisonRows, sourceAsOf, type ComparisonRow, type ComparisonSource } from "./comparison";

/**
 * Panorama de la competencia (v142, mejora 7 del spec de alertas): heatmap
 * categoría × vista y tendencia semanal. Pura, testeada en
 * `__tests__/overview.test.ts`. Usa las mismas filas que la Comparación.
 */

export type HeatCell = {
  /** % de Nosotros vs. el promedio de la competencia en $ (el de la tabla); null sin base. */
  delta: number | null;
  /** Competidores con precio / sin disponibilidad / relevados en total. */
  priced: number;
  unavailable: number;
  surveyed: number;
  /** Algún dato de la celda es viejo (⏱). */
  stale: boolean;
  /** Hay precios en US$ (no entran en el %). */
  hasUsd: boolean;
  occupancy: { free: number; total: number; pct: number } | null;
};

export function heatCell(row: ComparisonRow): HeatCell {
  const cells = Object.values(row.cells);
  return {
    delta: row.deltaPercent,
    priced: cells.filter((c) => c.price != null && c.availability !== "unavailable").length,
    unavailable: cells.filter((c) => c.availability === "unavailable").length,
    surveyed: cells.length,
    stale: cells.some((c) => c.stale),
    hasUsd: row.hasUsd,
    occupancy: row.occupancy ? { free: row.occupancy.free, total: row.occupancy.total, pct: row.occupancy.pct } : null,
  };
}

export type HeatTone = "empty" | "even" | "cheaper" | "cheaper-strong" | "pricier" | "pricier-strong";

/**
 * Color de la celda: sin dato no se pinta (nunca como 0%); dentro de ±`evenBand`
 * es "parejo"; a partir del umbral de alerta, el tono fuerte.
 */
export function heatTone(delta: number | null, thresholdPct: number, evenBand = 5): HeatTone {
  if (delta == null) return "empty";
  if (Math.abs(delta) < evenBand) return "even";
  if (delta < 0) return -delta >= thresholdPct ? "cheaper-strong" : "cheaper";
  return delta >= thresholdPct ? "pricier-strong" : "pricier";
}

/** Promedio por día de la competencia en $ (sin "Sin disponibilidad" ni US$), y cuántos lo forman. */
export function competitionAverage(row: ComparisonRow): { avg: number | null; n: number } {
  const prices = Object.values(row.cells)
    .filter((c) => c.price != null && c.currency === "ars" && c.availability !== "unavailable")
    .map((c) => c.price as number);
  if (prices.length === 0) return { avg: null, n: 0 };
  return { avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length), n: prices.length };
}

export type TrendSeries = { competition: (number | null)[]; ours: (number | null)[]; n: number[] };

/**
 * Tendencia semanal: para cada semana (de la más vieja a hoy), la tabla como
 * se veía ese día (`sourceAsOf`) → promedio de la competencia en $, cuántos
 * lo forman y "Nosotros". Clave `${categoryId}|${offsetDays}`.
 */
export function buildTrend(
  src: ComparisonSource,
  opts: { now: Date; weeks: number; offsets: number[]; toleranceDays: number; staleDays: number; rentalDays: number },
): { dates: string[]; trend: Record<string, TrendSeries> } {
  const dates: string[] = [];
  const trend: Record<string, TrendSeries> = {};
  for (let k = opts.weeks - 1; k >= 0; k--) {
    const asOf = new Date(opts.now.getTime() - k * 7 * 86_400_000);
    dates.push(formatDateInput(asOf));
    const snapshot = k === 0 ? src : sourceAsOf(src, asOf);
    for (const offsetDays of opts.offsets) {
      const { rows } = buildComparisonRows(snapshot, {
        offsetDays,
        now: asOf,
        toleranceDays: opts.toleranceDays,
        staleDays: opts.staleDays,
        rentalDays: opts.rentalDays,
        rateNow: opts.now,
      });
      for (const row of rows) {
        const series = (trend[`${row.categoryId}|${offsetDays}`] ??= { competition: [], ours: [], n: [] });
        const { avg, n } = competitionAverage(row);
        series.competition.push(avg);
        series.n.push(n);
        series.ours.push(row.ourPrice != null ? Math.round(row.ourPrice) : null);
      }
    }
  }
  return { dates, trend };
}
