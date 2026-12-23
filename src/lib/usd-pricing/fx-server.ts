import "server-only";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import {
  BLUELYTICS_URL,
  DOLARAPI_BLUE_URL,
  fxRefreshDue,
  parseBluelyticsBlue,
  parseDolarApiBlue,
  resolveFx,
  type FxSource,
  type FxState,
} from "./fx";

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    cache: "no-store",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`respondió ${res.status}`);
  return res.json();
}

/** Blue de venta: dolarapi.com y, si falla, bluelytics. Tira si ninguna responde bien. */
export async function fetchBlueRate(): Promise<{ rate: number; source: FxSource }> {
  const errors: string[] = [];
  try {
    const rate = parseDolarApiBlue(await fetchJson(DOLARAPI_BLUE_URL));
    if (rate != null) return { rate, source: "dolarapi" };
    errors.push("dolarapi.com: respuesta sin el blue de venta");
  } catch (e) {
    errors.push(`dolarapi.com: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    const rate = parseBluelyticsBlue(await fetchJson(BLUELYTICS_URL));
    if (rate != null) return { rate, source: "bluelytics" };
    errors.push("bluelytics: respuesta sin el blue de venta");
  } catch (e) {
    errors.push(`bluelytics: ${e instanceof Error ? e.message : String(e)}`);
  }
  throw new Error(errors.join(" · "));
}

async function ensureSettings() {
  return prisma.pricingFxSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** El dólar de precios vigente, con el último de la API y el estado de la consulta. */
export async function getPricingFx(): Promise<FxState> {
  const [settings, lastAuto] = await Promise.all([
    prisma.pricingFxSettings.findUnique({ where: { id: 1 } }),
    prisma.pricingFxRate.findFirst({ where: { source: { not: "manual" } }, orderBy: { createdAt: "desc" } }),
  ]);
  return resolveFx({
    mode: settings?.mode ?? "auto",
    manualRate: settings?.manualRate != null ? Number(settings.manualRate) : null,
    manualSetAt: settings?.manualSetAt ?? null,
    manualSetByName: settings?.manualSetByName ?? null,
    lastAuto: lastAuto ? { rate: Number(lastAuto.rate), source: lastAuto.source, createdAt: lastAuto.createdAt } : null,
    lastCheckedAt: settings?.lastCheckedAt ?? null,
    lastError: settings?.lastError ?? null,
  });
}

/**
 * Dólar de precios de un día (v277, el valor en dólares de un pago de una
 * reserva en dólares): hoy, el vigente; otro día, el último del historial
 * (`PricingFxRate`, empieza el 21/12/2026) hasta esa fecha y, si no hay, el
 * vigente. Null sin ninguno.
 */
export async function pricingRateAt(date: Date, now = new Date()): Promise<number | null> {
  const current = await getPricingFx();
  if (formatDateInput(date) >= formatDateInput(now)) return current.rate;
  const row = await prisma.pricingFxRate.findFirst({
    where: { createdAt: { lte: date } },
    orderBy: { createdAt: "desc" },
    select: { rate: true },
  });
  return row ? Number(row.rate) : current.rate;
}

export type FxRefreshResult =
  | { status: "skipped" }
  | { status: "unchanged"; rate: number }
  | { status: "changed"; rate: number; previous: number | null }
  | { status: "error"; error: string };

/**
 * Consulta la API del blue y guarda una fila nueva en el historial si el
 * valor cambió. Sin `force`, solo si pasó una hora desde la última consulta
 * (la llama el cron del sync cada 15 min). Nunca tira: un error queda en
 * `lastError` y se sigue usando el último valor.
 */
export async function refreshPricingFx(opts: { force?: boolean; now?: Date } = {}): Promise<FxRefreshResult> {
  const now = opts.now ?? new Date();
  const settings = await ensureSettings();
  if (!opts.force && !fxRefreshDue(settings.lastCheckedAt, now)) return { status: "skipped" };
  try {
    const { rate, source } = await fetchBlueRate();
    const last = await prisma.pricingFxRate.findFirst({
      where: { source: { not: "manual" } },
      orderBy: { createdAt: "desc" },
    });
    const previous = last ? Number(last.rate) : null;
    if (previous !== rate) {
      await prisma.pricingFxRate.create({ data: { rate, source } });
    }
    await prisma.pricingFxSettings.update({ where: { id: 1 }, data: { lastCheckedAt: now, lastError: null } });
    return previous === rate ? { status: "unchanged", rate } : { status: "changed", rate, previous };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await prisma.pricingFxSettings.update({ where: { id: 1 }, data: { lastCheckedAt: now, lastError: error.slice(0, 500) } });
    console.warn("[pricing-fx] no se pudo traer el dólar blue:", error);
    return { status: "error", error };
  }
}

/** Fija el dólar a mano (queda así hasta volver a automático). */
export async function setManualPricingFx(rate: number, authorName: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction([
    prisma.pricingFxSettings.upsert({
      where: { id: 1 },
      create: { id: 1, mode: "manual", manualRate: rate, manualSetByName: authorName, manualSetAt: now },
      update: { mode: "manual", manualRate: rate, manualSetByName: authorName, manualSetAt: now },
    }),
    prisma.pricingFxRate.create({ data: { rate, source: "manual", createdByName: authorName } }),
  ]);
}

/** Vuelve al blue de la API. */
export async function setAutoPricingFx(): Promise<void> {
  await prisma.pricingFxSettings.upsert({
    where: { id: 1 },
    create: { id: 1, mode: "auto" },
    update: { mode: "auto" },
  });
}
