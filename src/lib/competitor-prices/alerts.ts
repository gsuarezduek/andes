import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput, formatTime } from "@/lib/datetime";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { getCompetitorPriceSettings } from "./settings";
import { buildComparisonRows, loadComparisonSource, sourceAsOf, type ComparisonRow } from "./comparison";
import { addDaysToKey } from "./manual";
import {
  DEFAULT_ALERT_SETTINGS,
  evaluateRow,
  isDailyRunDue,
  reconcileAlerts,
  type AlertCell,
  type AlertSettings,
  type DesiredAlert,
} from "./alert-rules";

/**
 * Motor de alertas de la Competencia (v136). Corre después de cada cambio de
 * precios (acciones de la sección) y una vez por día desde el cron de
 * `/api/sync` (`maybeRunDailyCompetitorAlerts`). Idempotente: la misma
 * condición nunca abre dos alertas (`reconcileAlerts`), y dos evaluaciones a
 * la vez se serializan con un advisory lock.
 */

const ALERTS_LOCK_KEY = 74_136_001;
/** "Hace una semana" para la variación: 6 días, para que la carga del lunes anterior entre aunque hoy se cargue más temprano. */
const WEEK_AGO_MS = 6 * 86_400_000;

export type AlertSettingsValue = AlertSettings & {
  dailyHour: number;
  lastDailyRunOn: string | null;
  dateToleranceDays: number;
  offsetsDays: number[];
  rentalDurationDays: number;
};

export async function getAlertSettings(): Promise<AlertSettingsValue> {
  const [row, priceSettings] = await Promise.all([
    prisma.competitorAlertSettings.findUnique({ where: { id: 1 } }),
    getCompetitorPriceSettings(),
  ]);
  const d = DEFAULT_ALERT_SETTINGS;
  return {
    diffThresholdPct: row?.diffThresholdPct ?? d.diffThresholdPct,
    baseMode: row?.baseMode ?? d.baseMode,
    minCompetitorsWithPrice: row?.minCompetitorsWithPrice ?? d.minCompetitorsWithPrice,
    stockoutThresholdPct: row?.stockoutThresholdPct ?? d.stockoutThresholdPct,
    minCompetitorsQuoting: row?.minCompetitorsQuoting ?? d.minCompetitorsQuoting,
    weeklyChangePct: row?.weeklyChangePct ?? d.weeklyChangePct,
    ruleCheaper: row?.ruleCheaper ?? d.ruleCheaper,
    rulePricier: row?.rulePricier ?? d.rulePricier,
    ruleLowAvailability: row?.ruleLowAvailability ?? d.ruleLowAvailability,
    ruleStale: row?.ruleStale ?? d.ruleStale,
    ruleWeeklyChange: row?.ruleWeeklyChange ?? d.ruleWeeklyChange,
    highOccupancyPct: row?.highOccupancyPct ?? d.highOccupancyPct,
    lowOccupancyPct: row?.lowOccupancyPct ?? d.lowOccupancyPct,
    targetMarginPct: row?.targetMarginPct ?? d.targetMarginPct,
    scarcityMarginPct: row?.scarcityMarginPct ?? d.scarcityMarginPct,
    rentalDurationDays: priceSettings.rentalDurationDays,
    staleDays: priceSettings.stalePriceDays,
    dateToleranceDays: priceSettings.dateToleranceDays,
    offsetsDays: priceSettings.offsetsDays,
    dailyHour: row?.dailyHour ?? 8,
    lastDailyRunOn: row?.lastDailyRunOn ? dateToKey(row.lastDailyRunOn) : null,
  };
}

function toAlertCells(row: ComparisonRow, names: Map<string, string>): AlertCell[] {
  return Object.entries(row.cells)
    .filter(([id]) => names.has(id))
    .map(([id, c]) => ({
      competitorId: id,
      competitorName: names.get(id) as string,
      price: c.availability === "unavailable" ? null : c.price,
      currency: c.currency,
      availability: c.availability,
      stale: c.stale,
    }));
}

/** Qué alertas tienen que estar abiertas ahora (todas las categorías × vistas). */
export async function computeDesiredAlerts(now: Date, settings: AlertSettingsValue): Promise<DesiredAlert[]> {
  const todayKey = formatDateInput(now);
  const tol = settings.dateToleranceDays;
  const maxOffset = Math.max(0, ...settings.offsetsDays);
  const weekAgo = new Date(now.getTime() - WEEK_AGO_MS);
  const [src, overrides] = await Promise.all([
    loadComparisonSource({
      fromKey: addDaysToKey(todayKey, -7 - tol),
      toKey: addDaysToKey(todayKey, maxOffset + tol),
      rentalsToKey: addDaysToKey(todayKey, maxOffset + settings.rentalDurationDays),
    }),
    prisma.competitorAlertOverride.findMany(),
  ]);
  const before = sourceAsOf(src, weekAgo);
  const names = new Map(src.competitors.map((c) => [c.id, c.name]));
  const activeCompetitors = src.competitors.map((c) => ({ id: c.id, name: c.name }));
  const overrideFor = new Map(overrides.map((o) => [`${o.categoryId}|${o.offsetDays}`, o.diffThresholdPct]));

  const desired: DesiredAlert[] = [];
  for (const offsetDays of settings.offsetsDays) {
    const opts = {
      offsetDays,
      toleranceDays: tol,
      staleDays: settings.staleDays,
      rentalDays: settings.rentalDurationDays,
      // `dailyRate` es la tarifa de hoy: la temporada a des-aplicar es la de hoy.
      rateNow: now,
    };
    const cur = buildComparisonRows(src, { ...opts, now });
    const prev = buildComparisonRows(before, { ...opts, now: weekAgo });
    for (const row of cur.rows) {
      const prevRow = prev.rows.find((r) => r.categoryId === row.categoryId);
      desired.push(
        ...evaluateRow(
          {
            categoryId: row.categoryId,
            categoryLabel: row.categoryLabel,
            offsetDays,
            targetKey: cur.targetKey,
            ourPrice: row.ourPrice,
            occupancy: row.occupancy,
            cells: toAlertCells(row, names),
            activeCompetitors,
            previous: prevRow ? toAlertCells(prevRow, names) : null,
            diffThresholdPct: overrideFor.get(`${row.categoryId}|${offsetDays}`) ?? null,
          },
          settings,
        ),
      );
    }
  }
  return desired;
}

export type AlertRunSummary = { created: number; updated: number; resolved: number };

export async function evaluateCompetitorAlerts(now = new Date()): Promise<AlertRunSummary> {
  const settings = await getAlertSettings();
  const desired = await computeDesiredAlerts(now, settings);
  return prisma.$transaction(
    async (tx) => {
      // Bloqueante: una evaluación disparada por un guardado espera a la que
      // está corriendo (si la salteara, podría quedar sin ver lo recién cargado).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALERTS_LOCK_KEY})`;
      const existing = await tx.competitorAlert.findMany({
        where: { OR: [{ status: { in: ["new", "seen"] } }, { status: "resolved", snoozed: true }] },
        select: {
          id: true,
          fingerprint: true,
          status: true,
          snoozed: true,
          title: true,
          message: true,
          payload: true,
          suggestedAction: true,
        },
      });
      const changes = reconcileAlerts(desired, existing);
      if (changes.create.length) {
        await tx.competitorAlert.createMany({
          data: changes.create.map((d) => ({
            rule: d.rule,
            fingerprint: d.fingerprint,
            categoryId: d.categoryId,
            categoryLabel: d.categoryLabel,
            offsetDays: d.offsetDays,
            competitorId: d.competitorId,
            competitorName: d.competitorName,
            title: d.title,
            message: d.message,
            payload: d.payload as Prisma.InputJsonValue,
            suggestedAction: d.suggestedAction,
            suggestedPrice: d.suggestedPrice,
          })),
        });
      }
      for (const u of changes.update) {
        await tx.competitorAlert.update({
          where: { id: u.id },
          data: {
            title: u.title,
            message: u.message,
            payload: u.payload as Prisma.InputJsonValue,
            suggestedAction: u.suggestedAction,
            suggestedPrice: u.suggestedPrice,
          },
        });
      }
      if (changes.resolve.length) {
        await tx.competitorAlert.updateMany({
          where: { id: { in: changes.resolve }, status: { in: ["new", "seen"] } },
          data: { status: "resolved", resolvedAt: now, resolutionReason: "La condición ya no se cumple." },
        });
      }
      if (changes.unsnooze.length) {
        await tx.competitorAlert.updateMany({ where: { id: { in: changes.unsnooze } }, data: { snoozed: false } });
      }
      return { created: changes.create.length, updated: changes.update.length, resolved: changes.resolve.length };
    },
    { timeout: 20_000 },
  );
}

/** Para las acciones: evalúa sin que un fallo de las alertas tire abajo el guardado. */
export async function refreshCompetitorAlerts(): Promise<void> {
  try {
    await evaluateCompetitorAlerts();
  } catch (e) {
    console.error("[competitor-alerts] la evaluación falló:", e);
  }
}

/**
 * Evaluación diaria (precios que se ponen viejos, variación) aunque nadie
 * cargue nada. La llama el cron de `/api/sync` cada 15 min: corre una vez por
 * día a partir de `dailyHour` (Mendoza). El `updateMany` condicional reclama
 * el día, así dos crons simultáneos no la corren dos veces.
 */
export async function maybeRunDailyCompetitorAlerts(now = new Date()): Promise<AlertRunSummary | null> {
  const settings = await getAlertSettings();
  const todayKey = formatDateInput(now);
  const hour = Number(formatTime(now).slice(0, 2));
  if (!isDailyRunDue({ todayKey, hour, dailyHour: settings.dailyHour, lastRunKey: settings.lastDailyRunOn })) return null;
  const today = keyToDate(todayKey);
  await prisma.competitorAlertSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  const claimed = await prisma.competitorAlertSettings.updateMany({
    where: { id: 1, OR: [{ lastDailyRunOn: null }, { lastDailyRunOn: { not: today } }] },
    data: { lastDailyRunOn: today },
  });
  if (claimed.count === 0) return null;
  return evaluateCompetitorAlerts(now);
}

export async function countNewCompetitorAlerts(): Promise<number> {
  return prisma.competitorAlert.count({ where: { status: "new" } });
}
