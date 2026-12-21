import "server-only";
import { prisma } from "@/lib/prisma";
import { hasLlmKey } from "@/lib/llm-key";
import type { Competitor, CompetitorPriceStatus } from "@prisma/client";
import { getCompetitorPriceSettings, resolveOffsetsToWindows } from "./settings";
import { getAdapter } from "./adapters";
import { AUTOMATIC_PRICES_ENABLED, MANUAL_ADAPTER_KEY } from "./manual";
import { suggestCategory, extractPriceCitation } from "./llm";
import { resolveGroundedPrice } from "./grounding";
import { finishRun, buildRunMessage, errMsg } from "./log";
import { attemptWithRetries, competitorCheckResult, isStaleRun, type AttemptOutcome } from "./run-control";

/** Clave del advisory lock de Postgres que serializa el arranque de corridas. */
const COMPETITOR_RUN_LOCK_KEY = 74_130_001;
import type { CompetitorPriceAdapter, PriceCheckWindow, RawPriceItem } from "./types";

export type CompetitorRunResultSummary = {
  result: "success" | "partial" | "error";
  competitorsChecked: number;
  pricesFound: number;
  errors: number;
  message: string;
};

type ResolvedItem = {
  rawLabel: string;
  categoryId: string | null;
  price: number | null;
  currency: "ars" | "usd" | null;
  status: CompetitorPriceStatus;
  llmCitation: string | null;
  sourceUrl: string;
};

/**
 * Elige, por categoría, el ítem más barato entre los resueltos en una
 * ventana — varios autos de un competidor pueden mapear a la misma
 * categoría interna, y nos interesa "cuánto pagaría por un SUV ahí" (el
 * mínimo). Pura y testeable, separada de la orquestación con DB. Genérica
 * para poder testearla con objetos simples y usarla en el motor con el
 * `checkId` ya adjunto (ver `checkWindow`).
 */
export function pickCheapestPerCategory<T extends { categoryId: string | null; price: number | null }>(
  items: T[],
): Map<string, T> {
  const best = new Map<string, T>();
  for (const item of items) {
    if (item.categoryId == null || item.price == null) continue;
    const current = best.get(item.categoryId);
    if (!current || item.price < (current.price as number)) {
      best.set(item.categoryId, item);
    }
  }
  return best;
}

/** Resumen sin corrida (no se pudo arrancar). */
function notStarted(message: string): CompetitorRunResultSummary {
  return { result: "error", competitorsChecked: 0, pricesFound: 0, errors: 0, message };
}

/** Cierra como error las corridas que quedaron abiertas más de `STALE_RUN_MS` (el proceso murió: deploy, reinicio, cuelgue) y vuelve a "error" el estado de los competidores que quedaron a mitad de camino. */
export async function closeStaleRuns(now = new Date()): Promise<void> {
  const open = await prisma.competitorCheckRun.findMany({ where: { finishedAt: null }, select: { id: true, startedAt: true } });
  const stale = open.filter((r) => isStaleRun(r.startedAt, now));
  if (stale.length === 0) return;
  await prisma.competitorCheckRun.updateMany({
    where: { id: { in: stale.map((r) => r.id) } },
    data: { finishedAt: now, result: "error", message: "Interrumpida: la corrida nunca terminó (el servidor se reinició o se colgó)." },
  });
  await prisma.competitor.updateMany({
    where: { checkStatus: { in: ["pending", "running"] } },
    data: { checkStatus: "error", lastError: "La actualización se interrumpió antes de terminar." },
  });
}

/**
 * Abre una corrida si no hay otra en curso. El chequeo y el alta van dentro
 * de una transacción con un advisory lock de Postgres: dos clics seguidos (o
 * el cron y un clic) nunca arrancan dos corridas. Marca "pendiente" a cada
 * competidor automático activo, para que la lista en vivo los muestre en cola.
 */
export async function beginCompetitorPriceCheck(
  triggeredBy: "manual" | "cron",
): Promise<{ runId: string } | { error: string }> {
  if (!AUTOMATIC_PRICES_ENABLED) return { error: "La búsqueda automática de precios está desactivada." };
  await closeStaleRuns();
  return prisma.$transaction(async (tx) => {
    const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${COMPETITOR_RUN_LOCK_KEY}) AS locked`;
    if (!lock?.locked) return { error: "Ya hay una actualización arrancando." };
    const inProgress = await tx.competitorCheckRun.findFirst({ where: { finishedAt: null }, select: { id: true } });
    if (inProgress) return { error: "Ya hay una actualización en curso: esperá a que termine." };
    const run = await tx.competitorCheckRun.create({ data: { triggeredBy, startedAt: new Date() } });
    await tx.competitor.updateMany({
      where: { active: true, adapterKey: { not: MANUAL_ADAPTER_KEY } },
      data: { checkStatus: "pending" },
    });
    return { runId: run.id };
  });
}

/**
 * Motor de precios de la competencia. Mirror de `runBookingSync`
 * (src/lib/sync/engine.ts): ventanas de fecha resueltas desde settings,
 * tolerante a errores (el fallo de un competidor no aborta a los demás),
 * siempre cierra el `CompetitorCheckRun`. Secuencial entre competidores para
 * acotar la memoria pico de varios Chromium headless a la vez en el mismo
 * contenedor que sirve el wizard de entrega/devolución (prioridad #1 del
 * proyecto). Cada búsqueda (competidor × ventana) tiene timeout y
 * reintentos (`CompetitorPriceSettings`), y cada competidor deja su propio
 * estado (`checkStatus`, `lastOkAt`, `lastError`) para la lista en vivo.
 */
export async function executeCompetitorPriceCheck(runId: string): Promise<CompetitorRunResultSummary> {
  let competitorsChecked = 0;
  let pricesFound = 0;
  let errors = 0;
  const problems: string[] = [];

  try {
    const [competitors, categories, settings] = await Promise.all([
      // Los competidores "manual" no tienen sitio que consultar: sus precios
      // se cargan a mano (CompetitorCarPrice).
      prisma.competitor.findMany({ where: { active: true, adapterKey: { not: MANUAL_ADAPTER_KEY } }, orderBy: [{ ordering: "asc" }, { name: "asc" }] }),
      prisma.competitorCategory.findMany({ select: { id: true, label: true } }),
      getCompetitorPriceSettings(),
    ]);
    const windows = resolveOffsetsToWindows(settings.offsetsDays, settings.rentalDurationDays, new Date());
    const attemptOpts = {
      timeoutMs: settings.connectorTimeoutSeconds * 1000,
      retries: settings.connectorRetries,
      backoffMs: 5_000,
    };

    for (const competitor of competitors) {
      await prisma.competitor.update({
        where: { id: competitor.id },
        data: { checkStatus: "running", lastAttemptAt: new Date() },
      });

      let adapter: CompetitorPriceAdapter;
      try {
        adapter = getAdapter(competitor.adapterKey);
      } catch (e) {
        errors++;
        problems.push(`${competitor.name}: ${errMsg(e)}`);
        await prisma.competitor.update({
          where: { id: competitor.id },
          data: { checkStatus: "error", lastError: errMsg(e), lastAttempts: 0 },
        });
        continue;
      }
      competitorsChecked++;

      const windowResults: { offsetDays: number; outcome: AttemptOutcome<RawPriceItem[]> }[] = [];
      for (const window of windows) {
        const outcome = await attemptWithRetries(async (signal) => {
          const raw = await adapter.fetchPrices({ competitor, window, signal });
          return raw.status === "found" ? { status: "found" as const, value: raw.items } : raw;
        }, attemptOpts);
        windowResults.push({ offsetDays: window.offsetDays, outcome });
        try {
          pricesFound += await persistWindow(competitor, window, outcome, categories, runId);
        } catch (e) {
          windowResults[windowResults.length - 1] = {
            offsetDays: window.offsetDays,
            outcome: { kind: "error", reason: `al guardar: ${errMsg(e)}`, attempts: outcome.attempts },
          };
        }
      }

      const result = competitorCheckResult(windowResults);
      if (result.status !== "ok") errors++;
      if (result.error) problems.push(`${competitor.name}: ${result.error}`);
      const now = new Date();
      await prisma.competitor.update({
        where: { id: competitor.id },
        data: {
          checkStatus: result.status,
          lastError: result.error?.slice(0, 1000) ?? null,
          lastAttempts: result.attempts,
          ...(result.status === "ok" ? { lastOkAt: now } : {}),
        },
      });
    }
  } catch (e) {
    errors++;
    problems.push(`Corrida: ${errMsg(e)}`);
  }

  const result = errors === 0 ? "success" : pricesFound > 0 ? "partial" : "error";
  const message = buildRunMessage({ competitorsChecked, pricesFound, errors, problems });
  await finishRun(runId, result, competitorsChecked, pricesFound, errors, message);
  // Si algo cortó la corrida antes de llegar a algún competidor, no queda "pendiente" para siempre.
  await prisma.competitor.updateMany({
    where: { checkStatus: { in: ["pending", "running"] } },
    data: { checkStatus: "error", lastError: "La actualización terminó antes de llegar a este competidor." },
  });
  return { result, competitorsChecked, pricesFound, errors, message };
}

/** Arranca y ejecuta una corrida completa en la misma llamada (cron). El botón de la pantalla usa `begin` + `execute` en segundo plano. */
export async function runCompetitorPriceCheck(
  triggeredBy: "manual" | "cron" = "manual",
): Promise<CompetitorRunResultSummary> {
  const begun = await beginCompetitorPriceCheck(triggeredBy);
  if ("error" in begun) return notStarted(begun.error);
  return executeCompetitorPriceCheck(begun.runId);
}

/** Guarda el resultado de una búsqueda (competidor × ventana de fecha): todos los autos devueltos, categorizados y con precio resuelto. Devuelve cuántas categorías quedaron con precio actualizado. */
async function persistWindow(
  competitor: Competitor,
  window: PriceCheckWindow,
  outcome: AttemptOutcome<RawPriceItem[]>,
  categories: { id: string; label: string }[],
  runId: string,
): Promise<number> {
  if (outcome.kind !== "found") {
    await prisma.competitorPriceCheck.create({
      data: {
        competitorId: competitor.id,
        runId,
        checkedAt: new Date(),
        pickupDate: window.pickupDate,
        returnDate: window.returnDate,
        days: window.days,
        status: "unavailable",
        errorReason: outcome.reason,
      },
    });
    return 0;
  }
  const raw = { items: outcome.value };

  const resolved: ResolvedItem[] = [];
  for (const item of raw.items) {
    const categoryId = await resolveCategoryMapping(competitor.id, item.rawLabel, categories);
    const price = await resolveItemPrice(item);
    resolved.push({
      rawLabel: item.rawLabel,
      categoryId,
      price: price?.price ?? null,
      currency: price?.currency ?? null,
      status: price ? "auto_found" : "needs_review",
      llmCitation: price?.citationJson ?? null,
      sourceUrl: item.sourceUrl,
    });
  }

  // Log histórico completo: una fila por ítem devuelto, sin importar si
  // terminó siendo el más barato de su categoría o no.
  const created: (ResolvedItem & { checkId: string })[] = [];
  for (const r of resolved) {
    const row = await prisma.competitorPriceCheck.create({
      data: {
        competitorId: competitor.id,
        categoryId: r.categoryId,
        rawLabel: r.rawLabel,
        price: r.price,
        currency: r.currency,
        checkedAt: new Date(),
        pickupDate: window.pickupDate,
        returnDate: window.returnDate,
        days: window.days,
        sourceUrl: r.sourceUrl,
        status: r.status,
        llmCitation: r.llmCitation,
        runId,
      },
    });
    created.push({ ...r, checkId: row.id });
  }

  // "Precio actual" solo se pisa con el más barato por categoría de esta
  // ventana. Si ninguna quedó resuelta para una categoría, su
  // CompetitorCurrentPrice simplemente no se toca (nunca se borra el
  // último precio válido).
  const cheapest = pickCheapestPerCategory(created);
  for (const [categoryId, best] of cheapest) {
    await prisma.competitorCurrentPrice.upsert({
      where: {
        competitorId_categoryId_pickupOffsetDays: {
          competitorId: competitor.id,
          categoryId,
          pickupOffsetDays: window.offsetDays,
        },
      },
      create: {
        competitorId: competitor.id,
        categoryId,
        pickupOffsetDays: window.offsetDays,
        priceCheckId: best.checkId,
        lastCheckedAt: new Date(),
      },
      update: { priceCheckId: best.checkId, lastCheckedAt: new Date() },
    });
  }

  return cheapest.size;
}

/** Resuelve el precio de un ítem: selectores primero (si el adaptador trajo un candidato), LLM de respaldo después. Ambos caminos pasan por el chequeo de grounding — nunca se confía en un precio no verificado contra el texto crudo. */
async function resolveItemPrice(
  item: RawPriceItem,
): Promise<{ price: number; currency: "ars" | "usd"; citationJson: string | null } | null> {
  if (item.priceCandidate) {
    const grounded = resolveGroundedPrice(
      { priceText: item.priceCandidate.priceText, currency: item.priceCandidate.currency, vehicleLabel: item.rawLabel },
      item.rawText,
    );
    if (grounded) return { ...grounded, citationJson: null };
  }

  if (await hasLlmKey()) {
    try {
      const citation = await extractPriceCitation(item.rawText);
      if (citation) {
        const grounded = resolveGroundedPrice(citation, item.rawText);
        if (grounded) return { ...grounded, citationJson: JSON.stringify(citation) };
      }
    } catch {
      // best-effort: si el LLM falla, el ítem queda needs_review.
    }
  }

  return null;
}

/** Resuelve la categoría interna de un `rawLabel`. Si es nuevo, pide una sugerencia al LLM (best-effort) y crea la fila pendiente de confirmación — la sugerencia NUNCA se usa sola, solo cuenta una vez que un humano la confirma en la cola de revisión. */
async function resolveCategoryMapping(
  competitorId: string,
  rawLabel: string,
  categories: { id: string; label: string }[],
): Promise<string | null> {
  const existing = await prisma.competitorCategoryMapping.findUnique({
    where: { competitorId_rawLabel: { competitorId, rawLabel } },
  });
  if (existing) return existing.categoryId;

  let suggestedCategoryId: string | null = null;
  if (await hasLlmKey()) {
    try {
      suggestedCategoryId = await suggestCategory(rawLabel, categories);
    } catch {
      suggestedCategoryId = null;
    }
  }
  await prisma.competitorCategoryMapping.create({
    data: { competitorId, rawLabel, suggestedCategoryId },
  });
  return null;
}
