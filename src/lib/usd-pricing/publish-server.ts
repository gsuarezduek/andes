import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { formatArs } from "@/lib/contract";
import { formatDateInput } from "@/lib/datetime";
import { getWebRatesData, type WebRatesData } from "@/lib/web-rates-data";
import { fetchWebSeasonsRaw, putWebFx, replaceWebSeasons, updateWebRates, type RawWebSeasonRow } from "@/lib/vehicle-blocks/web-client";
import { getPricingFx } from "./fx-server";
import { getUsdPricingData } from "./server";
import {
  buildPublishPlan,
  fxMovedEnough,
  publishedInputs,
  sameInputs,
  type PublishPlan,
  type PublishStatus,
  type PublishedInputs,
  type VrcSeasonRow,
} from "./publish";
import { desiredWebFx, parseWebFxPayload, sameWebFx, WEB_NOTICE_DAYS_DEFAULT, type WebFxPayload } from "./web-fx";

/**
 * Publicar los precios en USD en VikRentCar (v268). El botón solo deja la
 * publicación pendiente (rápido) y la corrida va con `after()`; el sync
 * reintenta lo pendiente o fallido y republica solo si el dólar se movió más
 * de 2 % contra el publicado. Una corrida a la vez (candado con vencimiento).
 * Nunca tira: el error queda en `PricingPublish.lastError`.
 */

const LOCK_MS = 3 * 60 * 1000;
const FX_AUTHOR = "Andes (dólar)";

async function ensureRow() {
  return prisma.pricingPublish.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

async function acquireLock(): Promise<boolean> {
  const now = new Date();
  const res = await prisma.pricingPublish.updateMany({
    where: { id: 1, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  return res.count === 1;
}

async function releaseLock() {
  await prisma.pricingPublish.update({ where: { id: 1 }, data: { lockedUntil: null } });
}

/** Lo que hay cargado hoy en Andes, en el formato que se publica. */
async function currentInputs(): Promise<{ inputs: PublishedInputs; names: Map<number, string> }> {
  const data = await getUsdPricingData();
  return {
    inputs: publishedInputs(data.models, data.years, data.specialDays),
    names: new Map(data.models.map((m) => [m.wpCarId, m.name])),
  };
}

/** El plan de la web para unos datos publicados y un dólar. */
export async function planFor(inputs: PublishedInputs, rate: number, loaded?: WebRatesData, now = new Date()): Promise<PublishPlan> {
  const web = loaded ?? (await getWebRatesData());
  const tiers = web.longRentalTiers;
  const names = new Map(web.models.map((m) => [m.wpCarId, m.name]));
  const webTables = new Map(web.models.map((m) => [m.wpCarId, m.webRates]));
  const today = formatDateInput(now);
  const thisYear = Number(today.slice(0, 4));
  const years = Object.keys(inputs.years).map(Number);
  const lastYear = Math.max(thisYear, ...years);
  const plan = buildPublishPlan({
    models: Object.entries(inputs.prices).map(([id, prices]) => ({
      wpCarId: Number(id),
      name: names.get(Number(id)) ?? `Modelo #${id}`,
      prices,
    })),
    calendar: {
      highMonthsByYear: new Map(Object.entries(inputs.years).map(([y, months]) => [Number(y), months])),
      specialDays: new Set(Object.keys(inputs.specialDays)),
    },
    labels: new Map(Object.entries(inputs.specialDays)),
    rate,
    webTables,
    tiers,
    fromKey: `${today.slice(0, 7)}-01`,
    toKey: `${lastYear}-12-31`,
  });
  // Modelos de Andes sin los cuatro precios: quedan con su precio de 1 día y sin temporadas.
  for (const m of web.models) {
    if (!inputs.prices[String(m.wpCarId)]) plan.skipped.push({ wpCarId: m.wpCarId, name: m.name, reason: "faltan precios en USD" });
  }
  return plan;
}

/** Pide publicar lo cargado hoy con el dólar de hoy. La corrida va aparte (`runPricingPublish`). */
export async function requestPricingPublish(authorName: string): Promise<{ error?: string }> {
  const [fx, { inputs }] = await Promise.all([getPricingFx(), currentInputs()]);
  if (fx.rate == null) return { error: "Todavía no hay dólar de precios." };
  if (Object.keys(inputs.prices).length === 0) return { error: "Ningún modelo tiene los cuatro precios cargados." };
  const row = await ensureRow();
  if (row.status === "restoring") return { error: "Se está restaurando la web: esperá a que termine." };
  await prisma.pricingPublish.update({
    where: { id: 1 },
    data: {
      enabled: true,
      inputs: inputs as unknown as Prisma.InputJsonValue,
      rate: fx.rate,
      status: "pending",
      lastError: null,
      requestedByName: authorName,
    },
  });
  return {};
}

/** Pide volver la web a la foto de antes de la primera publicación. */
export async function requestPricingRestore(authorName: string): Promise<{ error?: string }> {
  const row = await ensureRow();
  if (!row.seasonsSnapshot) return { error: "No hay una foto de la web para restaurar." };
  await prisma.pricingPublish.update({
    where: { id: 1 },
    data: { status: "restoring", lastError: null, requestedByName: authorName },
  });
  return {};
}

/** La foto de la web antes de tocarla por primera vez: temporadas y tabla de precios. */
async function takeSnapshot(): Promise<{ error?: string }> {
  const seasons = await fetchWebSeasonsRaw();
  if (!seasons.ok) return { error: seasons.message };
  const rates = await prisma.wpCarRate.findMany({ orderBy: [{ wpCarId: "asc" }, { days: "asc" }] });
  await prisma.pricingPublish.update({
    where: { id: 1 },
    data: {
      seasonsSnapshot: seasons.seasons as unknown as Prisma.InputJsonValue,
      ratesSnapshot: rates.map((r) => ({ wpCarId: r.wpCarId, days: r.days, cost: Number(r.cost) })),
      snapshotAt: new Date(),
    },
  });
  return {};
}

/** Copia en Andes lo que quedó en la web (sin esperar al próximo sync). */
async function mirror(seasons: VrcSeasonRow[], cars: { wpCarId: number; rates: { days: number; cost: number }[] }[]) {
  await prisma.$transaction([
    prisma.seasonRate.deleteMany({}),
    ...(seasons.length > 0
      ? [
          prisma.seasonRate.createMany({
            data: seasons
              .filter((s) => s.val_pcent === 2)
              .map((s) => ({
                fromSeconds: s.from,
                toSeconds: s.to,
                year: s.year,
                diffPercent: s.type === 2 ? -s.diffcost : s.diffcost,
                carIds: s.idcars,
              })),
          }),
        ]
      : []),
    ...cars.flatMap((c) =>
      c.rates.map((r) => prisma.wpCarRate.updateMany({ where: { wpCarId: c.wpCarId, days: r.days }, data: { cost: r.cost } })),
    ),
  ]);
}

/** Manda la tabla de precios de cada modelo. Devuelve los errores por modelo. */
async function pushTables(
  cars: { wpCarId: number; name: string; rates: { days: number; cost: number }[] }[],
  author: string,
  opts: { skipGone?: boolean } = {},
) {
  const errors: string[] = [];
  for (const car of cars) {
    const res = await updateWebRates(car.wpCarId, car.rates, author);
    if (!res.ok) {
      // Al restaurar, un modelo que ya no está en la web no traba el resto.
      if (opts.skipGone && res.kind === "gone") continue;
      errors.push(`${car.name}: ${res.message}`);
      if (res.kind === "config") break; // plugin viejo o sin token: los demás van a fallar igual
    }
  }
  return errors;
}

async function runPublish(row: Awaited<ReturnType<typeof ensureRow>>): Promise<{ error: string | null }> {
  const inputs = row.inputs as unknown as PublishedInputs | null;
  const rate = row.rate != null ? Number(row.rate) : null;
  const author = row.requestedByName ?? "Andes";
  if (!inputs || rate == null) return { error: "No hay nada para publicar." };

  if (!row.seasonsSnapshot) {
    const snap = await takeSnapshot();
    if (snap.error) return { error: `No se pudo guardar la foto de la web: ${snap.error}` };
  }
  const plan = await planFor(inputs, rate);
  if (plan.cars.length === 0) return { error: "Ningún modelo se puede publicar." };

  const seasons = await replaceWebSeasons(
    plan.seasons.map(({ extra, ...s }) => ({ ...extra, ...s })),
    author,
  );
  if (!seasons.ok) return { error: `Temporadas: ${seasons.message}` };
  const errors = await pushTables(plan.cars, author);
  await mirror(plan.seasons, errors.length === 0 ? plan.cars : []);
  if (errors.length > 0) return { error: `Precios por días: ${errors.join(" · ")}` };

  const summary = `${plan.seasons.length} temporadas y ${plan.cars.length} modelos con dólar ${formatArs(rate)}`;
  await prisma.$transaction([
    prisma.pricingPublish.update({
      where: { id: 1 },
      data: { status: "ok", lastError: null, publishedAt: new Date(), publishedByName: author, lastSummary: summary },
    }),
    prisma.pricingEdit.create({ data: { kind: "publish", summary: `Publicado en la web: ${summary}`, authorName: author } }),
  ]);
  return { error: null };
}

/** Columnas de la foto que vuelven a la web (todas menos el id). */
function snapshotRow(r: RawWebSeasonRow): Record<string, string | number | null> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => k !== "id"));
}

/** Una fila de la foto como la guarda el sync en `SeasonRate` (solo % de recargo o descuento). */
function mirrorRow(r: RawWebSeasonRow) {
  const type = Number(r.type);
  if (Number(r.val_pcent) !== 2 || (type !== 1 && type !== 2) || r.from == null || r.to == null) return [];
  const diff = Number(r.diffcost ?? 0);
  return [
    {
      fromSeconds: Number(r.from),
      toSeconds: Number(r.to),
      year: r.year == null || r.year === "" ? null : Number(r.year),
      diffPercent: type === 2 ? -diff : diff,
      carIds: [...String(r.idcars ?? "").matchAll(/-(\d+)-/g)].map((m) => Number(m[1])),
    },
  ];
}

async function runRestore(row: Awaited<ReturnType<typeof ensureRow>>): Promise<{ error: string | null }> {
  const author = row.requestedByName ?? "Andes";
  const seasons = (row.seasonsSnapshot as unknown as RawWebSeasonRow[] | null) ?? [];
  const rates = (row.ratesSnapshot as unknown as { wpCarId: number; days: number; cost: number }[] | null) ?? [];
  const res = await replaceWebSeasons(seasons.map(snapshotRow), author);
  if (!res.ok) return { error: `Temporadas: ${res.message}` };
  const byCar = new Map<number, { days: number; cost: number }[]>();
  for (const r of rates) byCar.set(r.wpCarId, [...(byCar.get(r.wpCarId) ?? []), { days: r.days, cost: r.cost }]);
  const names = new Map((await getWebRatesData()).models.map((m) => [m.wpCarId, m.name]));
  const cars = [...byCar.entries()].map(([wpCarId, list]) => ({ wpCarId, name: names.get(wpCarId) ?? `Modelo #${wpCarId}`, rates: list }));
  const errors = await pushTables(cars, author, { skipGone: true });
  if (errors.length > 0) return { error: `Precios por días: ${errors.join(" · ")}` };
  await prisma.$transaction([
    prisma.wpCarRate.deleteMany({}),
    prisma.wpCarRate.createMany({ data: rates }),
    prisma.seasonRate.deleteMany({}),
    prisma.seasonRate.createMany({ data: seasons.flatMap(mirrorRow) }),
  ]);
  await prisma.$transaction([
    // La foto ya volvió: la próxima publicación saca una nueva.
    prisma.pricingPublish.update({
      where: { id: 1 },
      data: {
        enabled: false,
        status: "idle",
        lastError: null,
        seasonsSnapshot: Prisma.DbNull,
        ratesSnapshot: Prisma.DbNull,
        snapshotAt: null,
        lastSummary: `Restaurada la web de antes (${seasons.length} temporadas)`,
      },
    }),
    prisma.pricingEdit.create({
      data: { kind: "publish", summary: `Restaurada la web de antes de publicar (${seasons.length} temporadas)`, authorName: author },
    }),
  ]);
  return { error: null };
}

/**
 * Corre lo pendiente (publicar o restaurar), con candado. Lo llaman el botón
 * (con `after()`) y el sync. Devuelve el error, si hubo.
 */
export async function runPricingPublish(): Promise<{ ran: boolean; error: string | null }> {
  const row = await ensureRow();
  const action =
    row.status === "pending" || row.status === "error"
      ? "publish"
      : row.status === "restoring" || row.status === "restore-error"
        ? "restore"
        : null;
  if (!action) return { ran: false, error: null };
  if (!(await acquireLock())) return { ran: false, error: null };
  try {
    const fresh = await ensureRow();
    let res: { error: string | null };
    try {
      res = action === "publish" ? await runPublish(fresh) : await runRestore(fresh);
    } catch (e) {
      res = { error: e instanceof Error ? e.message : String(e) };
    }
    await prisma.pricingPublish.update({
      where: { id: 1 },
      data: {
        lastAttemptAt: new Date(),
        ...(res.error ? { status: action === "publish" ? "error" : "restore-error", lastError: res.error.slice(0, 1000) } : {}),
      },
    });
    // Los pesos de la web cambiaron: el dólar de la web (y el aviso) van detrás.
    if (!res.error) await syncWebFx(fresh.requestedByName ?? "Andes");
    return { ran: true, error: res.error };
  } finally {
    await releaseLock();
  }
}

async function noticeSettings(): Promise<{ enabled: boolean; days: number }> {
  const s = await prisma.pricingFxSettings.findUnique({ where: { id: 1 } });
  return { enabled: s?.webNoticeEnabled ?? false, days: s?.webNoticeDays ?? WEB_NOTICE_DAYS_DEFAULT };
}

/** Lo que tiene que tener la web hoy (dólar y aviso) y lo último que aceptó. */
async function webFxNow(): Promise<{ desired: WebFxPayload | null; sent: WebFxPayload | null }> {
  const [row, fx, notice] = await Promise.all([ensureRow(), getPricingFx(), noticeSettings()]);
  const sent = parseWebFxPayload(row.webFxSent);
  const desired = desiredWebFx({
    publishEnabled: row.enabled,
    publishStatus: row.status as PublishStatus,
    publishedRate: row.rate != null ? Number(row.rate) : null,
    currentRate: fx.rate,
    noticeEnabled: notice.enabled,
    noticeDays: notice.days,
    sent,
  });
  return { desired, sent };
}

/**
 * Manda a la web (andes-sync `PUT /fx`) el dólar y el aviso si cambiaron
 * contra lo último que aceptó (v273). Lo llaman el sync, una publicación que
 * terminó bien y la llave del aviso. Nunca tira: el error queda en
 * `PricingPublish.webFxError` y se reintenta en el próximo sync.
 */
export async function syncWebFx(author = "Andes"): Promise<{ sent: boolean; error: string | null }> {
  const { desired, sent } = await webFxNow();
  const row = await ensureRow();
  if (!desired || (sameWebFx(desired, sent) && !row.webFxError)) return { sent: false, error: null };
  const res = await putWebFx(desired, author).catch((e: unknown) => ({
    ok: false as const,
    kind: "error" as const,
    message: e instanceof Error ? e.message : String(e),
  }));
  if (!res.ok) {
    await prisma.pricingPublish.update({ where: { id: 1 }, data: { webFxError: res.message.slice(0, 500) } });
    return { sent: false, error: res.message };
  }
  await prisma.pricingPublish.update({
    where: { id: 1 },
    data: { webFxSent: desired as unknown as Prisma.InputJsonValue, webFxSentAt: new Date(), webFxError: null },
  });
  return { sent: true, error: null };
}

/**
 * En cada sync: si está publicado y el dólar se movió más de 2 % contra el
 * publicado, republica lo mismo con el dólar nuevo; y reintenta lo pendiente.
 */
export async function syncPricingPublish(): Promise<{ error: string | null }> {
  const row = await ensureRow();
  if (row.enabled && row.status === "ok") {
    const fx = await getPricingFx();
    const published = row.rate != null ? Number(row.rate) : null;
    if (fx.rate != null && fxMovedEnough(published, fx.rate)) {
      await prisma.$transaction([
        prisma.pricingPublish.update({
          where: { id: 1 },
          data: { rate: fx.rate, status: "pending", requestedByName: FX_AUTHOR },
        }),
        prisma.pricingEdit.create({
          data: {
            kind: "publish",
            summary: `El dólar pasó de ${formatArs(published)} a ${formatArs(fx.rate)}: se republican los precios`,
            authorName: FX_AUTHOR,
          },
        }),
      ]);
    }
  }
  const res = await runPricingPublish();
  // Sin corrida (o si falló), igual se mantiene al día el dólar de la web.
  if (!res.ran || res.error) await syncWebFx();
  return { error: res.error };
}

export type PublishState = {
  enabled: boolean;
  status: PublishStatus;
  rate: number | null;
  publishedAt: Date | null;
  publishedByName: string | null;
  lastError: string | null;
  lastAttemptAt: Date | null;
  lastSummary: string | null;
  hasSnapshot: boolean;
  snapshotAt: Date | null;
  /** Lo cargado hoy no es lo publicado. */
  unpublishedChanges: boolean;
  /** El dólar y el aviso de la web (v273). */
  webFx: {
    sent: WebFxPayload | null;
    sentAt: Date | null;
    error: string | null;
    /** Lo que corresponde no es lo que tiene la web (se manda en el próximo sync). */
    outdated: boolean;
    noticeEnabled: boolean;
    noticeDays: number;
  };
};

export async function getPricingPublishState(current?: PublishedInputs): Promise<PublishState> {
  const row = await ensureRow();
  const inputs = current ?? (await currentInputs()).inputs;
  const [{ desired, sent }, notice] = await Promise.all([webFxNow(), noticeSettings()]);
  return {
    enabled: row.enabled,
    status: row.status as PublishStatus,
    rate: row.rate != null ? Number(row.rate) : null,
    publishedAt: row.publishedAt,
    publishedByName: row.publishedByName,
    lastError: row.lastError,
    lastAttemptAt: row.lastAttemptAt,
    lastSummary: row.lastSummary,
    hasSnapshot: row.seasonsSnapshot != null,
    snapshotAt: row.snapshotAt,
    unpublishedChanges: row.enabled && !sameInputs(row.inputs as unknown as PublishedInputs | null, inputs),
    webFx: {
      sent,
      sentAt: row.webFxSentAt,
      error: row.webFxError,
      outdated: desired != null && !sameWebFx(desired, sent),
      noticeEnabled: notice.enabled,
      noticeDays: notice.days,
    },
  };
}

/** Lo mínimo para el polling de la pantalla (sin recalcular lo cargado). */
export async function getPricingPublishStatus(): Promise<{ status: PublishStatus; running: boolean; lastError: string | null }> {
  const row = await ensureRow();
  return {
    status: row.status as PublishStatus,
    running: row.lockedUntil != null && row.lockedUntil > new Date(),
    lastError: row.lastError,
  };
}
