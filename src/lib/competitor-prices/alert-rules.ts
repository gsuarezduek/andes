import type { CompetitorAlertRule } from "@prisma/client";
import { formatArs } from "@/lib/contract";

/**
 * Reglas de alerta de la Competencia (v136, spec de alertas mejoras 2 y 4).
 * Pura (sin Prisma): recibe las filas de la Comparación —las mismas que ve la
 * tabla— y devuelve qué alertas tienen que estar abiertas; `reconcileAlerts`
 * decide qué crear, actualizar o resolver. Testeada en
 * `__tests__/alert-rules.test.ts`.
 */

export type AlertSettings = {
  diffThresholdPct: number;
  baseMode: "average" | "minimum";
  minCompetitorsWithPrice: number;
  stockoutThresholdPct: number;
  minCompetitorsQuoting: number;
  weeklyChangePct: number;
  staleDays: number;
  ruleCheaper: boolean;
  rulePricier: boolean;
  ruleLowAvailability: boolean;
  ruleStale: boolean;
  ruleWeeklyChange: boolean;
};

export const DEFAULT_ALERT_SETTINGS: Omit<AlertSettings, "staleDays"> = {
  diffThresholdPct: 15,
  baseMode: "average",
  minCompetitorsWithPrice: 2,
  stockoutThresholdPct: 50,
  minCompetitorsQuoting: 2,
  weeklyChangePct: 20,
  ruleCheaper: true,
  rulePricier: true,
  ruleLowAvailability: true,
  ruleStale: true,
  ruleWeeklyChange: true,
};

/** Lo que una regla necesita de una celda competidor × categoría. */
export type AlertCell = {
  competitorId: string;
  competitorName: string;
  /** Precio por día; null = "Sin disponibilidad". */
  price: number | null;
  currency: "ars" | "usd" | null;
  availability: "available" | "limited" | "unavailable";
  stale: boolean;
};

export type AlertRowInput = {
  categoryId: string;
  categoryLabel: string;
  offsetDays: number;
  /** "YYYY-MM-DD" del retiro que representa la vista. */
  targetKey: string;
  /** Tarifa diaria propia (ARS). */
  ourPrice: number | null;
  /** Solo competidores ACTIVOS con dato en esta vista (precio o sin disponibilidad). */
  cells: AlertCell[];
  /** Todos los competidores activos (para "sin cotizar"). */
  activeCompetitors: { id: string; name: string }[];
  /** La misma fila como se veía hace ~una semana (variación); null si no se calcula. */
  previous: AlertCell[] | null;
  /** Umbral de diferencia propio de esta categoría × vista. */
  diffThresholdPct?: number | null;
};

export type DesiredAlert = {
  fingerprint: string;
  rule: CompetitorAlertRule;
  categoryId: string;
  categoryLabel: string;
  offsetDays: number;
  competitorId: string | null;
  competitorName: string | null;
  title: string;
  message: string;
  payload: Record<string, unknown>;
};

export function rangeLabel(offsetDays: number): string {
  return offsetDays === 0 ? "Hoy" : `+${offsetDays}`;
}

export const RULE_LABELS: Record<CompetitorAlertRule, string> = {
  cheaper: "Más baratos que la competencia",
  pricier: "Más caros que la competencia",
  low_availability: "Poca disponibilidad de la competencia",
  stale: "Precios viejos o sin cotizar",
  weekly_change: "Variación semanal brusca",
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function signedPct(n: number): string {
  const r = Math.round(n);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r)}%`;
}

function names(cells: { competitorName: string }[]): string {
  return cells.map((c) => c.competitorName).join(", ");
}

/**
 * Base de competencia (promedio o mínimo) de los competidores con precio, o
 * null si no se puede comparar: menos de `min` con precio, o algún precio en
 * US$ (nunca se mezclan monedas: sin conversión, no hay base).
 */
export function competitionBase(
  cells: AlertCell[],
  mode: "average" | "minimum",
  min: number,
): { base: number; priced: AlertCell[] } | null {
  const priced = cells.filter((c) => c.price != null && c.availability !== "unavailable");
  if (priced.length === 0 || priced.length < min) return null;
  if (priced.some((c) => c.currency !== "ars")) return null;
  const prices = priced.map((c) => c.price as number);
  const base = mode === "minimum" ? Math.min(...prices) : prices.reduce((a, b) => a + b, 0) / prices.length;
  return base > 0 ? { base, priced } : null;
}

export function evaluateRow(row: AlertRowInput, s: AlertSettings): DesiredAlert[] {
  const out: DesiredAlert[] = [];
  const where = `${row.categoryLabel} ${rangeLabel(row.offsetDays)}`;
  const fp = (rule: CompetitorAlertRule, extra?: string) =>
    [rule, row.categoryId, row.offsetDays, extra].filter((x) => x != null).join("|");
  const make = (
    rule: CompetitorAlertRule,
    message: string,
    payload: Record<string, unknown>,
    competitor?: { id: string; name: string; fpExtra?: string },
  ): DesiredAlert => ({
    fingerprint: fp(rule, competitor?.fpExtra ?? competitor?.id),
    rule,
    categoryId: row.categoryId,
    categoryLabel: row.categoryLabel,
    offsetDays: row.offsetDays,
    competitorId: competitor?.id ?? null,
    competitorName: competitor?.name ?? null,
    title: `${RULE_LABELS[rule]} · ${competitor ? `${competitor.name} · ` : ""}${where}`,
    message,
    payload: { targetKey: row.targetKey, ...payload },
  });

  const baseLabel = s.baseMode === "minimum" ? "el mínimo" : "el promedio";
  const now = competitionBase(row.cells, s.baseMode, s.minCompetitorsWithPrice);
  const priced = row.cells.filter((c) => c.price != null && c.availability !== "unavailable");

  // 1 y 2 — diferencia contra la competencia.
  if ((s.ruleCheaper || s.rulePricier) && row.ourPrice != null && now) {
    const threshold = row.diffThresholdPct ?? s.diffThresholdPct;
    const delta = ((row.ourPrice - now.base) / now.base) * 100;
    const rule: CompetitorAlertRule | null =
      s.ruleCheaper && delta <= -threshold ? "cheaper" : s.rulePricier && delta >= threshold ? "pricier" : null;
    if (rule) {
      const limited = now.priced.filter((c) => c.availability === "limited");
      out.push(
        make(
          rule,
          `Nosotros ${formatArs(row.ourPrice)}/día (tarifa diaria vigente) vs. ${baseLabel} de la competencia ` +
            `${formatArs(now.base)}/día (${now.priced.length} competidores: ${names(now.priced)}): ` +
            `${signedPct(delta)}, umbral ${threshold}%.` +
            (limited.length ? ` Con disponibilidad limitada: ${names(limited)}.` : ""),
          {
            ourPrice: row.ourPrice,
            base: round1(now.base),
            baseMode: s.baseMode,
            deltaPct: round1(delta),
            thresholdPct: threshold,
            competitors: now.priced.map((c) => ({ id: c.competitorId, name: c.competitorName, price: c.price })),
          },
        ),
      );
    }
  }

  // 3 — poca disponibilidad: sobre los RELEVADOS (con precio o sin disponibilidad).
  if (s.ruleLowAvailability && row.cells.length > 0) {
    const unavailable = row.cells.filter((c) => c.availability === "unavailable");
    const pct = (unavailable.length / row.cells.length) * 100;
    if (unavailable.length > 0 && (pct >= s.stockoutThresholdPct || priced.length < s.minCompetitorsQuoting)) {
      out.push(
        make(
          "low_availability",
          `${unavailable.length} de ${row.cells.length} competidores relevados sin autos (${Math.round(pct)}%): ` +
            `${names(unavailable)}. Con precio: ${priced.length ? names(priced) : "ninguno"}.`,
          {
            surveyed: row.cells.length,
            unavailable: unavailable.map((c) => c.competitorName),
            withPrice: priced.map((c) => c.competitorName),
            pct: round1(pct),
            thresholdPct: s.stockoutThresholdPct,
          },
        ),
      );
    }
  }

  // 4 — precios viejos o competidores activos sin cotizar en esta ventana.
  if (s.ruleStale) {
    const stale = row.cells.filter((c) => c.stale);
    const surveyedIds = new Set(row.cells.map((c) => c.competitorId));
    const missing = row.activeCompetitors.filter((c) => !surveyedIds.has(c.id));
    if (stale.length > 0 || missing.length > 0) {
      const parts: string[] = [];
      if (stale.length) parts.push(`Cotizado hace más de ${s.staleDays} días: ${names(stale)}.`);
      if (missing.length) parts.push(`Sin cotizar ni "sin disponibilidad" en esta ventana: ${missing.map((m) => m.name).join(", ")}.`);
      out.push(
        make("stale", parts.join(" "), {
          stale: stale.map((c) => c.competitorName),
          missing: missing.map((m) => m.name),
        }),
      );
    }
  }

  // 5 — variación semanal (por competidor y del promedio/mínimo de la categoría).
  if (s.ruleWeeklyChange && row.previous && priced.length >= s.minCompetitorsWithPrice) {
    for (const cur of priced) {
      const prev = row.previous.find((p) => p.competitorId === cur.competitorId);
      if (!prev || prev.price == null || prev.availability === "unavailable" || prev.currency !== cur.currency) continue;
      const change = (((cur.price as number) - prev.price) / prev.price) * 100;
      if (Math.abs(change) < s.weeklyChangePct) continue;
      out.push(
        make(
          "weekly_change",
          `${cur.competitorName} pasó de ${formatArs(prev.price)} a ${formatArs(cur.price as number)}/día en una semana ` +
            `(${signedPct(change)}, umbral ${s.weeklyChangePct}%).`,
          { before: prev.price, after: cur.price, changePct: round1(change), currency: cur.currency },
          { id: cur.competitorId, name: cur.competitorName },
        ),
      );
    }
    const before = competitionBase(row.previous, s.baseMode, s.minCompetitorsWithPrice);
    if (now && before) {
      const change = ((now.base - before.base) / before.base) * 100;
      if (Math.abs(change) >= s.weeklyChangePct) {
        out.push({
          ...make(
            "weekly_change",
            `${baseLabel === "el mínimo" ? "El mínimo" : "El promedio"} de la competencia pasó de ` +
              `${formatArs(before.base)} a ${formatArs(now.base)}/día en una semana (${signedPct(change)}, umbral ${s.weeklyChangePct}%).`,
            { before: round1(before.base), after: round1(now.base), changePct: round1(change), baseMode: s.baseMode },
          ),
          fingerprint: fp("weekly_change", "base"),
        });
      }
    }
  }

  return out;
}

export type ExistingAlert = {
  id: string;
  fingerprint: string;
  status: "new" | "seen" | "resolved";
  snoozed: boolean;
  title: string;
  message: string;
  payload: unknown;
};

export type AlertChanges = {
  create: DesiredAlert[];
  update: { id: string; title: string; message: string; payload: Record<string, unknown> }[];
  /** Abiertas cuya condición ya no se cumple: se resuelven solas. */
  resolve: string[];
  /** Resueltas a mano cuya condición se cortó: la próxima vez que se cumpla, se abre una nueva. */
  unsnooze: string[];
};

/**
 * Una evaluación → cambios. `existing` = las abiertas (new/seen) más las
 * resueltas a mano todavía `snoozed`. Mientras haya una abierta con la misma
 * huella no se crea otra (se actualiza el mensaje si cambió el número); una
 * resuelta a mano con la condición vigente no se reabre.
 */
export function reconcileAlerts(desired: DesiredAlert[], existing: ExistingAlert[]): AlertChanges {
  const changes: AlertChanges = { create: [], update: [], resolve: [], unsnooze: [] };
  const open = new Map(existing.filter((e) => e.status !== "resolved").map((e) => [e.fingerprint, e]));
  const snoozed = new Map(existing.filter((e) => e.status === "resolved" && e.snoozed).map((e) => [e.fingerprint, e]));
  const wanted = new Set<string>();
  for (const d of desired) {
    if (wanted.has(d.fingerprint)) continue;
    wanted.add(d.fingerprint);
    const current = open.get(d.fingerprint);
    if (current) {
      if (
        current.title !== d.title ||
        current.message !== d.message ||
        stableJson(current.payload) !== stableJson(d.payload)
      ) {
        changes.update.push({ id: current.id, title: d.title, message: d.message, payload: d.payload });
      }
    } else if (!snoozed.has(d.fingerprint)) {
      changes.create.push(d);
    }
  }
  for (const [fingerprint, e] of open) if (!wanted.has(fingerprint)) changes.resolve.push(e.id);
  for (const [fingerprint, e] of snoozed) if (!wanted.has(fingerprint)) changes.unsnooze.push(e.id);
  return changes;
}

/** JSON con las claves ordenadas: `jsonb` de Postgres no conserva el orden de las claves. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** ¿Toca la evaluación diaria? A partir de `dailyHour` (Mendoza), una vez por día. */
export function isDailyRunDue(opts: { todayKey: string; hour: number; dailyHour: number; lastRunKey: string | null }): boolean {
  return opts.hour >= opts.dailyHour && opts.lastRunKey !== opts.todayKey;
}
