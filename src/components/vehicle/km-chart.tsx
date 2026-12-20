"use client";

import { useEffect, useRef, useState } from "react";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { findSuspiciousKm, type KmCorrectionInfo } from "@/lib/inspection-km";
import { KmCorrectionButton } from "@/components/vehicle/km-correction-button";

export type KmChartPoint = {
  id: string;
  /** Km vigente: el corregido si un admin lo corrigió, si no el firmado (v259). */
  km: number;
  signedKm: number;
  correction: KmCorrectionInfo | null;
  date: Date; // fecha real de retiro (entrega) o devolución (devolución), no cuándo se cargó
  type: "handover" | "return_";
  clientName: string;
  userName: string | null;
};

type Range = "1m" | "3m" | "all";
const RANGES: { key: Range; label: string; days: number | null }[] = [
  { key: "1m", label: "Último mes", days: 30 },
  { key: "3m", label: "3 meses", days: 90 },
  { key: "all", label: "Todo", days: null },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const MARGIN = { top: 14, right: 18, bottom: 28, left: 62 };
const PAD_X = 10; // aire entre el eje y el primer/último punto
const CHART_H = 210;
// Escala mínima del eje de km: con lecturas casi iguales la línea no se
// estira para exagerar diferencias de 3 km.
const MIN_KM_SPAN = 100;

const fmt = (n: number) => n.toLocaleString("es-AR");
const typeLabel = (t: KmChartPoint["type"]) => (t === "handover" ? "Entrega" : "Devolución");

/** Ticks "redondos" (1/2/5 × 10^n) que cubren [min, max] — nunca números crudos. */
function niceTicks(min: number, max: number, count: number): number[] {
  if (min === max) return [min];
  const rawStep = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const niceResidual = residual > 5 ? 10 : residual > 2 ? 5 : residual > 1 ? 2 : 1;
  const step = niceResidual * magnitude;
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

function axisDate(d: Date, spanDays: number): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Mendoza",
    ...(spanDays <= 120 ? { day: "2-digit", month: "2-digit" } : { month: "short", year: "2-digit" }),
  }).format(d);
}

function evenTicks(t0: number, tSpan: number, count: number): Date[] {
  return Array.from({ length: count }, (_, k) => new Date(t0 + (k * tSpan) / (count - 1)));
}

/** Períodos largos: una marca por inicio de mes (hora Mendoza, UTC−3), salteando meses si no entran. */
function monthTicks(t0: number, t1: number, maxCount: number): Date[] {
  const start = new Date(t0 - 3 * 60 * 60 * 1000);
  const months: Date[] = [];
  for (let y = start.getUTCFullYear(), m = start.getUTCMonth() + 1; ; m++) {
    const d = new Date(Date.UTC(y, m, 1, 3));
    if (d.getTime() > t1) break;
    months.push(d);
  }
  const every = Math.max(1, Math.ceil(months.length / maxCount));
  return months.filter((_, i) => i % every === 0);
}

/** Desde cuándo se ve cada período: anclado en la última lectura, no en hoy (un auto parado igual muestra su último mes de uso). */
function rangeStart(data: KmChartPoint[], range: Range): number {
  const days = RANGES.find((r) => r.key === range)?.days;
  const last = data[data.length - 1].date.getTime();
  return days == null ? data[0].date.getTime() : last - days * DAY_MS;
}

function visibleIndexes(data: KmChartPoint[], range: Range): number[] {
  const from = rangeStart(data, range);
  return data.flatMap((d, i) => (d.date.getTime() >= from ? [i] : []));
}

/** Período inicial: el más corto que tenga al menos 2 lecturas. */
function initialRange(data: KmChartPoint[]): Range {
  if (data.length < 2) return "all";
  return RANGES.find((r) => visibleIndexes(data, r.key).length >= 2)?.key ?? "all";
}

/**
 * Gráfico SVG de evolución del kilometraje (v259). La escala de km se ajusta
 * a las lecturas del período elegido (sin las dudosas) y el eje X va por
 * fecha real, así la pendiente muestra cuánto anduvo el auto. Sin scroll
 * horizontal: el gráfico mide el ancho del contenedor y el eje de km queda
 * siempre a la vista. Detalle por punto con hover/tap.
 */
export function KmChart({ data, canCorrect }: { data: KmChartPoint[]; canCorrect: boolean }) {
  const [range, setRange] = useState<Range>(() => initialRange(data));
  const [active, setActive] = useState<{ index: number; x: number; y: number } | null>(null);
  const [width, setWidth] = useState(600);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.max(260, Math.round(entries[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (data.length < 2) {
    return (
      <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
        Todavía no hay suficientes inspecciones para graficar el kilometraje.
      </p>
    );
  }

  const suspicious = findSuspiciousKm(data.map((d) => ({ km: d.km, date: d.date, trusted: d.correction != null })));
  const visible = visibleIndexes(data, range);
  const normal = visible.filter((i) => !suspicious.has(i));

  const w = width;
  const h = CHART_H;
  const innerW = w - MARGIN.left - MARGIN.right;
  const innerH = h - MARGIN.top - MARGIN.bottom;

  // Escala Y: solo las lecturas creíbles del período.
  const scaleKms = (normal.length > 0 ? normal : visible).map((i) => data[i].km);
  let lo = Math.min(...scaleKms);
  let hi = Math.max(...scaleKms);
  if (hi - lo < MIN_KM_SPAN) {
    const mid = (lo + hi) / 2;
    lo = Math.max(0, Math.floor(mid - MIN_KM_SPAN / 2));
    hi = lo + MIN_KM_SPAN;
  }
  const yTicks = niceTicks(lo, hi, 4);
  const domainMin = yTicks[0];
  const domainMax = yTicks[yTicks.length - 1];
  const domainRange = domainMax - domainMin || 1;
  const y = (km: number) => {
    const clamped = Math.min(domainMax, Math.max(domainMin, km));
    return MARGIN.top + innerH - ((clamped - domainMin) / domainRange) * innerH;
  };

  // Escala X: tiempo real del período.
  const t0 = range === "all" ? data[visible[0]].date.getTime() : rangeStart(data, range);
  const t1 = data[data.length - 1].date.getTime();
  const tSpan = t1 - t0 || 1;
  const x = (d: Date) => MARGIN.left + PAD_X + ((d.getTime() - t0) / tSpan) * (innerW - 2 * PAD_X);

  const spanDays = tSpan / DAY_MS;
  const xTickCount = Math.max(2, Math.min(6, Math.floor(innerW / 70)));
  const xTicks = spanDays <= 120 ? evenTicks(t0, tSpan, xTickCount) : monthTicks(t0, t1, xTickCount);

  const linePoints = normal.map((i) => `${x(data[i].date)},${y(data[i].km)}`).join(" ");
  const areaPoints =
    normal.length > 0
      ? `${x(data[normal[0]].date)},${y(domainMin)} ${linePoints} ${x(data[normal[normal.length - 1]].date)},${y(domainMin)}`
      : "";

  const driven = normal.length >= 2 ? data[normal[normal.length - 1]].km - data[normal[0]].km : null;
  const suspiciousList = [...suspicious].map((i) => data[i]);
  const hovered = active ? data[active.index] : null;

  function show(i: number, e: React.MouseEvent) {
    e.stopPropagation();
    setActive({ index: i, x: e.clientX, y: e.clientY });
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-lg bg-foreground/5 p-1" role="group" aria-label="Período">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => {
                setRange(r.key);
                setActive(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                range === r.key ? "bg-background text-foreground shadow-sm" : "text-foreground/60 hover:text-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        {driven != null && (
          <p className="text-xs text-foreground/60">
            <span className="font-semibold text-foreground">{fmt(driven)} km</span> recorridos en el período
          </p>
        )}
      </div>

      <div ref={boxRef} className="w-full">
        {visible.length < 2 ? (
          <p className="px-1 py-8 text-center text-sm text-foreground/50">Menos de dos lecturas en este período.</p>
        ) : (
          <svg
            width={w}
            height={h}
            viewBox={`0 0 ${w} ${h}`}
            className="block"
            role="img"
            aria-label="Evolución del kilometraje"
            onClick={() => setActive(null)}
          >
            {/* Referencias Y: líneas horizontales + km, en valores redondos */}
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={MARGIN.left} x2={w - MARGIN.right} y1={y(t)} y2={y(t)} stroke="var(--foreground)" strokeOpacity="0.1" />
                <text x={MARGIN.left - 8} y={y(t)} dy="3" fontSize="10" textAnchor="end" fill="var(--foreground)" fillOpacity="0.55">
                  {fmt(t)}
                </text>
              </g>
            ))}

            {/* Referencias X: fechas repartidas en el tiempo del período */}
            {xTicks.map((d, k) => (
              <text
                key={k}
                x={x(d)}
                y={h - MARGIN.bottom + 16}
                fontSize="10"
                textAnchor={spanDays > 120 ? "middle" : k === 0 ? "start" : k === xTicks.length - 1 ? "end" : "middle"}
                fill="var(--foreground)"
                fillOpacity="0.55"
              >
                {axisDate(d, spanDays)}
              </text>
            ))}

            {active && (
              <line
                x1={x(data[active.index].date)}
                x2={x(data[active.index].date)}
                y1={MARGIN.top}
                y2={h - MARGIN.bottom}
                className="text-blue-600 dark:text-blue-400"
                stroke="currentColor"
                strokeOpacity="0.35"
              />
            )}

            <g className="text-blue-600 dark:text-blue-400">
              {areaPoints && <polygon points={areaPoints} fill="currentColor" fillOpacity="0.1" />}
              <polyline points={linePoints} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            </g>

            {visible.map((i) => {
              const d = data[i];
              const isSuspicious = suspicious.has(i);
              const isActive = active?.index === i;
              const cx = x(d.date);
              const cy = y(d.km);
              return (
                <g key={d.id} className={isSuspicious ? "text-amber-500" : "text-blue-600 dark:text-blue-400"}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isActive ? 6 : isSuspicious ? 5 : 4}
                    fill={isSuspicious ? "var(--background)" : "currentColor"}
                    stroke={isSuspicious ? "currentColor" : "var(--background)"}
                    strokeWidth="2"
                  />
                  {/* Hit target ampliado (28px) para hover en desktop y tap en celular */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r="14"
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={(e) => show(i, e)}
                    onMouseMove={(e) => {
                      e.stopPropagation();
                      setActive((a) => (a && a.index === i ? { ...a, x: e.clientX, y: e.clientY } : a));
                    }}
                    onMouseLeave={(e) => {
                      e.stopPropagation();
                      setActive(null);
                    }}
                    // En celular no hay hover: el tap abre el detalle; cerrar es tocar afuera.
                    onClick={(e) => show(i, e)}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {suspiciousList.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg bg-amber-500/10 p-3 text-sm">
          <p className="font-medium text-amber-800 dark:text-amber-300">
            {suspiciousList.length === 1
              ? "Una lectura no cierra con las demás y no cuenta para la escala del gráfico."
              : `${suspiciousList.length} lecturas no cierran con las demás y no cuentan para la escala del gráfico.`}
            {!canCorrect && (suspiciousList.length === 1 ? " Pedile a un admin que la corrija." : " Pedile a un admin que las corrija.")}
          </p>
          {suspiciousList.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-foreground/80">
                {typeLabel(d.type)} del {formatDate(d.date)} · <strong>{fmt(d.km)} km</strong>
                <span className="block truncate text-xs text-foreground/50">{d.clientName}</span>
              </p>
              {canCorrect && (
                <KmCorrectionButton
                  inspectionId={d.id}
                  signedKm={d.signedKm}
                  label={`${typeLabel(d.type)} del ${formatDate(d.date)}`}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {hovered && active && (
        <div
          className="pointer-events-none fixed z-50 w-64 rounded-lg border border-foreground/15 bg-background p-3 text-xs shadow-xl"
          style={{
            left: Math.min(active.x + 14, (typeof window !== "undefined" ? window.innerWidth : 9999) - 280),
            top: active.y + 18,
          }}
        >
          <p className="flex items-center gap-2 text-sm font-semibold">
            <span>{typeLabel(hovered.type)}</span>
            <span className="font-normal text-foreground/50">{fmt(hovered.km)} km</span>
          </p>
          {hovered.correction && (
            <p className="mt-0.5 text-foreground/60">
              Corregido por {hovered.correction.userName} · se firmó {fmt(hovered.signedKm)} km
            </p>
          )}
          {suspicious.has(active.index) && (
            <p className="mt-0.5 font-medium text-amber-700 dark:text-amber-400">Lectura dudosa: no cuenta para la escala</p>
          )}
          <p className="mt-0.5 text-foreground/60">{formatDateTime(hovered.date)}</p>
          <p className="mt-1 text-foreground/80">{hovered.clientName}</p>
          <p className="text-foreground/50">Responsable: {hovered.userName ?? "—"}</p>
        </div>
      )}
    </div>
  );
}
