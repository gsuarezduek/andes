"use client";

import { useEffect, useRef, useState } from "react";
import { formatArs } from "@/lib/contract";
import { rangeLabel } from "@/lib/competitor-prices/alert-rules";
import type { TrendSeries } from "@/lib/competitor-prices/overview";

const MARGIN = { top: 14, right: 92, bottom: 26, left: 52 };
const CHART_H = 200;
// Paleta validada (categórica, slots 1 y 2) — azul = competencia, naranja = Nosotros (además punteado).
const COMPETITION = "text-[#257de0] dark:text-[#338ced]";
const OURS = "text-[#f47230] dark:text-[#e76624]";

/** Ticks "redondos" (1/2/5 × 10^n) que cubren [min, max]. */
function niceTicks(min: number, max: number, count: number): number[] {
  if (min === max) return [min];
  const rawStep = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const step = (residual > 5 ? 10 : residual > 2 ? 5 : residual > 1 ? 2 : 1) * magnitude;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) ticks.push(v);
  return ticks;
}

function axisMoney(v: number): string {
  return v >= 1000 ? `$ ${Math.round(v / 1000)} mil` : `$ ${Math.round(v)}`;
}

function shortDate(key: string): string {
  const [, m, d] = key.split("-");
  return `${d}/${m}`;
}

/** Path con cortes donde no hay dato (nunca se inventa un tramo). */
function pathFor(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(i)},${y(v)} `;
    pen = true;
  });
  return d.trim();
}

function lastIndex(values: (number | null)[]): number {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] != null) return i;
  return -1;
}

/**
 * Tendencia semanal del promedio por día de la competencia (en $), con la
 * tarifa propia superpuesta. Un punto por semana = lo que mostraba la tabla
 * ese día; sin cotizaciones esa semana, la línea se corta.
 */
export function TrendChart({
  categories,
  offsets,
  dates,
  trend,
}: {
  categories: { id: string; label: string }[];
  offsets: number[];
  dates: string[];
  trend: Record<string, TrendSeries>;
}) {
  const firstWithData =
    categories.find((c) => offsets.some((o) => trend[`${c.id}|${o}`]?.competition.some((v) => v != null))) ?? categories[0];
  const [categoryId, setCategoryId] = useState(firstWithData?.id ?? "");
  const [offset, setOffset] = useState(offsets.includes(30) ? 30 : (offsets[0] ?? 0));
  const [active, setActive] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const series = trend[`${categoryId}|${offset}`] ?? { competition: [], ours: [], n: [] };
  const all = [...series.competition, ...series.ours].filter((v): v is number => v != null);
  const hasCompetition = series.competition.some((v) => v != null);
  const category = categories.find((c) => c.id === categoryId);

  const w = Math.max(width ?? 0, 320);
  const innerW = w - MARGIN.left - MARGIN.right;
  const innerH = CHART_H - MARGIN.top - MARGIN.bottom;
  const ticks = all.length ? niceTicks(Math.min(...all) * 0.95, Math.max(...all) * 1.05, 4) : [0];
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (i: number) => MARGIN.left + (dates.length <= 1 ? innerW / 2 : (i / (dates.length - 1)) * innerW);
  const y = (v: number) => MARGIN.top + innerH - ((v - lo) / (hi - lo || 1)) * innerH;

  const readIndex = active ?? Math.max(lastIndex(series.competition), lastIndex(series.ours), dates.length - 1);
  const lastComp = lastIndex(series.competition);
  const lastOurs = lastIndex(series.ours);
  // Etiquetas directas al final de cada línea, separadas si quedan encimadas.
  let compLabelY = lastComp >= 0 ? y(series.competition[lastComp] as number) : 0;
  let oursLabelY = lastOurs >= 0 ? y(series.ours[lastOurs] as number) : 0;
  if (lastComp >= 0 && lastOurs >= 0 && Math.abs(compLabelY - oursLabelY) < 14) {
    if (compLabelY <= oursLabelY) {
      compLabelY -= 7;
      oursLabelY += 7;
    } else {
      compLabelY += 7;
      oursLabelY -= 7;
    }
  }
  const labelStep = Math.max(1, Math.ceil(dates.length / 6));

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Tendencia</h2>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Categoría"
          value={categoryId}
          onChange={(e) => {
            setActive(null);
            setCategoryId(e.target.value);
          }}
          className="rounded-lg border border-foreground/15 bg-background px-2 py-2 text-sm"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <div role="radiogroup" aria-label="Vista" className="flex gap-1 rounded-lg bg-foreground/5 p-1">
          {offsets.map((o) => (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={o === offset}
              onClick={() => {
                setActive(null);
                setOffset(o);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${o === offset ? "bg-background shadow-sm" : "text-foreground/60"}`}
            >
              {rangeLabel(o)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground/70">
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden className={COMPETITION}>
            <line x1="1" x2="21" y1="4" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          Promedio de la competencia
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden className={OURS}>
            <line x1="1" x2="21" y1="4" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" strokeLinecap="round" />
          </svg>
          Nosotros
        </span>
      </div>

      <div ref={boxRef} className="rounded-xl border border-foreground/10 p-3">
        {!hasCompetition ? (
          <p className="py-10 text-center text-sm text-foreground/50">
            Todavía no hay cotizaciones de {category?.label ?? "esta categoría"} en {rangeLabel(offset)} en las últimas{" "}
            {dates.length} semanas.
          </p>
        ) : (
          <>
            <p className="mb-1 text-xs tabular-nums text-foreground/70">
              <span className="font-medium text-foreground">Semana al {shortDate(dates[readIndex])}</span>
              {" · "}Competencia{" "}
              {series.competition[readIndex] != null
                ? `${formatArs(series.competition[readIndex] as number)} (${series.n[readIndex]} ${series.n[readIndex] === 1 ? "cotización" : "cotizaciones"})`
                : "sin datos"}
              {" · "}Nosotros {series.ours[readIndex] != null ? formatArs(series.ours[readIndex] as number) : "—"}
            </p>
            <svg
              viewBox={`0 0 ${w} ${CHART_H}`}
              className="block h-[200px]"
              style={{ width: width == null ? "100%" : w }}
              role="img"
              aria-label={`Tendencia de ${category?.label ?? ""} en ${rangeLabel(offset)}`}
              onMouseLeave={() => setActive(null)}
            >
              {ticks.map((t) => (
                <g key={t}>
                  <line
                    x1={MARGIN.left}
                    x2={w - MARGIN.right}
                    y1={y(t)}
                    y2={y(t)}
                    stroke="var(--foreground)"
                    strokeOpacity="0.1"
                  />
                  <text x={MARGIN.left - 6} y={y(t)} dy="3" fontSize="10" textAnchor="end" fill="var(--foreground)" fillOpacity="0.55">
                    {axisMoney(t)}
                  </text>
                </g>
              ))}
              {dates.map((d, i) =>
                (dates.length - 1 - i) % labelStep === 0 ? (
                  <text
                    key={d}
                    x={x(i)}
                    y={CHART_H - MARGIN.bottom + 16}
                    fontSize="10"
                    textAnchor="middle"
                    fill="var(--foreground)"
                    fillOpacity="0.55"
                  >
                    {shortDate(d)}
                  </text>
                ) : null,
              )}
              {active != null ? (
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={MARGIN.top}
                  y2={CHART_H - MARGIN.bottom}
                  stroke="var(--foreground)"
                  strokeOpacity="0.25"
                />
              ) : null}

              <g className={OURS}>
                <path
                  d={pathFor(series.ours, x, y)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {series.ours.map((v, i) =>
                  v != null && (i === active || i === lastOurs) ? (
                    <circle key={i} cx={x(i)} cy={y(v)} r="4" fill="currentColor" stroke="var(--background)" strokeWidth="2" />
                  ) : null,
                )}
              </g>
              <g className={COMPETITION}>
                <path
                  d={pathFor(series.competition, x, y)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {series.competition.map((v, i) =>
                  v != null ? (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={i === active ? 5 : 4}
                      fill="currentColor"
                      stroke="var(--background)"
                      strokeWidth="2"
                    />
                  ) : null,
                )}
              </g>

              {lastComp >= 0 ? (
                <text x={x(lastComp) + 8} y={compLabelY} dy="3" fontSize="10" fill="var(--foreground)">
                  Competencia
                </text>
              ) : null}
              {lastOurs >= 0 ? (
                <text x={x(lastOurs) + 8} y={oursLabelY} dy="3" fontSize="10" fill="var(--foreground)">
                  Nosotros
                </text>
              ) : null}

              {/* Zonas de toque/hover por semana, más anchas que la marca. */}
              {dates.map((d, i) => {
                const half = dates.length <= 1 ? innerW / 2 : innerW / (dates.length - 1) / 2;
                return (
                  <rect
                    key={d}
                    x={x(i) - half}
                    y={MARGIN.top}
                    width={half * 2}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => setActive(i)}
                  />
                );
              })}
            </svg>
          </>
        )}
      </div>

      <p className="text-xs text-foreground/50">
        Un punto por semana: el promedio por día (solo $, sin &quot;Sin disponibilidad&quot;) que mostraba la tabla ese día
        para {rangeLabel(offset)}. &quot;Nosotros&quot; es la tarifa actual de VikRentCar para esas fechas, con temporadas
        (no se guarda el historial de tarifas).
      </p>

      {hasCompetition ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-foreground/60 hover:text-foreground">Ver datos</summary>
          <table className="mt-2 w-full text-xs tabular-nums">
            <thead>
              <tr className="text-left text-foreground/50">
                <th className="py-1 font-medium">Semana al</th>
                <th className="py-1 text-right font-medium">Competencia</th>
                <th className="py-1 text-right font-medium">Cotizaciones</th>
                <th className="py-1 text-right font-medium">Nosotros</th>
              </tr>
            </thead>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d} className="border-t border-foreground/5">
                  <td className="py-1">{shortDate(d)}</td>
                  <td className="py-1 text-right">
                    {series.competition[i] != null ? formatArs(series.competition[i] as number) : "—"}
                  </td>
                  <td className="py-1 text-right">{series.n[i] || "—"}</td>
                  <td className="py-1 text-right">{series.ours[i] != null ? formatArs(series.ours[i] as number) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </section>
  );
}
