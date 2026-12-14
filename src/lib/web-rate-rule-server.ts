import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getLongRentalTiers } from "@/lib/long-rental-settings";
import { updateWebRates } from "@/lib/vehicle-blocks/web-client";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { planWebRateRule, restoreTargets } from "@/lib/web-rate-rule";

/**
 * La tabla de precios por días de la web sigue la regla de alquiler largo
 * (v221). Con la llave prendida (`ConditionSettings.webRatesFromRule`), cada
 * sync manda a la web las filas que no coinciden; cada cambio queda en
 * `WebRateChange` (respaldo e historial). Nunca tira.
 */

async function loadTable(): Promise<{ wpCarId: number; webRates: [number, number][] }[]> {
  const rows = await prisma.wpCarRate.findMany({ orderBy: [{ wpCarId: "asc" }, { days: "asc" }] });
  const byCar = new Map<number, [number, number][]>();
  for (const r of rows) {
    const list = byCar.get(r.wpCarId) ?? [];
    list.push([r.days, Number(r.cost)]);
    byCar.set(r.wpCarId, list);
  }
  return [...byCar.entries()].map(([wpCarId, webRates]) => ({ wpCarId, webRates }));
}

async function modelNames(): Promise<Map<number, string>> {
  const vehicles = await prisma.vehicle.findMany({
    where: { wpCarId: { not: null } },
    select: { wpCarId: true, brand: true, model: true },
  });
  return new Map(vehicles.map((v) => [v.wpCarId!, vehicleBrandModel(v)]));
}

/** Manda a la web una lista de precios de un modelo y, si la toma, la anota en Andes. */
async function pushCar(
  wpCarId: number,
  rows: { days: number; oldCost: number; newCost: number }[],
  batchId: string,
  author: string,
  kind: "rule" | "restore",
): Promise<{ ok: true; rows: number } | { ok: false; config: boolean; message: string }> {
  const res = await updateWebRates(
    wpCarId,
    rows.map((r) => ({ days: r.days, cost: r.newCost })),
    author,
  );
  if (!res.ok) return { ok: false, config: res.kind === "config", message: res.message };
  const missing = new Set(res.missing);
  const applied = rows.filter((r) => !missing.has(r.days));
  await prisma.$transaction([
    prisma.webRateChange.createMany({
      data: applied.map((r) => ({ batchId, wpCarId, days: r.days, oldCost: r.oldCost, newCost: r.newCost, author, kind })),
    }),
    ...applied.map((r) =>
      prisma.wpCarRate.updateMany({ where: { wpCarId, days: r.days }, data: { cost: r.newCost } }),
    ),
  ]);
  return { ok: true, rows: applied.length };
}

export type ApplyResult = { cars: number; rows: number; error: string | null };

/** Si la llave está prendida, lleva la tabla de la web a la regla. */
export async function applyWebRateRule(author: string): Promise<ApplyResult> {
  const settings = await prisma.conditionSettings.findUnique({ where: { id: 1 } });
  if (!settings?.webRatesFromRule) return { cars: 0, rows: 0, error: null };

  const [table, tiers, names] = await Promise.all([loadTable(), getLongRentalTiers(), modelNames()]);
  const plans = planWebRateRule(table, tiers);
  const batchId = randomUUID();
  const errors: string[] = [];
  let cars = 0;
  let rows = 0;
  for (const plan of plans) {
    const res = await pushCar(plan.wpCarId, plan.changes, batchId, author, "rule");
    if (res.ok) {
      cars += 1;
      rows += res.rows;
      continue;
    }
    errors.push(`${names.get(plan.wpCarId) ?? `modelo #${plan.wpCarId}`}: ${res.message}`);
    if (res.config) break; // plugin viejo o sin token: los demás van a fallar igual
  }
  const error = errors.length > 0 ? errors.join(" · ") : null;
  await prisma.conditionSettings.update({
    where: { id: 1 },
    data: { webRatesError: error, ...(errors.length < plans.length || plans.length === 0 ? { webRatesAppliedAt: new Date() } : {}) },
  });
  return { cars, rows, error };
}

/**
 * Prende la llave y aplica ya mismo. La primera vez (o después de restaurar)
 * guarda una foto de toda la tabla de la web: es lo que vuelve con «Restaurar».
 */
export async function enableWebRateRule(author: string): Promise<ApplyResult> {
  const existing = await prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { webRatesRuleSince: true } });
  const since = existing?.webRatesRuleSince ?? new Date();
  if (!existing?.webRatesRuleSince) {
    const rows = await prisma.wpCarRate.findMany();
    const batchId = randomUUID();
    await prisma.webRateChange.createMany({
      data: rows.map((r) => ({
        batchId,
        wpCarId: r.wpCarId,
        days: r.days,
        oldCost: r.cost,
        newCost: r.cost,
        author,
        kind: "snapshot",
        createdAt: since,
      })),
    });
  }
  await prisma.conditionSettings.upsert({
    where: { id: 1 },
    create: { id: 1, webRatesFromRule: true, webRatesRuleSince: since },
    update: { webRatesFromRule: true, webRatesRuleSince: since },
  });
  return applyWebRateRule(author);
}

/** Apaga la llave: la tabla de la web queda como está. */
export async function disableWebRateRule(): Promise<void> {
  await prisma.conditionSettings.updateMany({ where: { id: 1 }, data: { webRatesFromRule: false } });
}

/**
 * Apaga la llave y vuelve la tabla de la web a la foto que se sacó al
 * prenderla (menos el precio de 1 día, que se deja como está).
 */
export async function restoreWebRates(author: string): Promise<{ cars: number; rows: number; error: string | null }> {
  const settings = await prisma.conditionSettings.findUnique({ where: { id: 1 } });
  if (!settings) return { cars: 0, rows: 0, error: null };
  await disableWebRateRule();

  if (!settings.webRatesRuleSince) return { cars: 0, rows: 0, error: null };
  const snapshot = await prisma.webRateChange.findMany({
    where: { kind: "snapshot", createdAt: settings.webRatesRuleSince },
    select: { wpCarId: true, days: true, oldCost: true },
  });
  const current = new Map(
    (await prisma.wpCarRate.findMany()).map((r) => [`${r.wpCarId}:${r.days}`, Number(r.cost)] as const),
  );
  const targets = restoreTargets(
    snapshot.map((s) => ({ wpCarId: s.wpCarId, days: s.days, cost: Number(s.oldCost) })),
    current,
  );
  const names = await modelNames();
  const batchId = randomUUID();
  const errors: string[] = [];
  let cars = 0;
  let rows = 0;
  for (const [wpCarId, items] of targets) {
    const res = await pushCar(wpCarId, items, batchId, author, "restore");
    if (res.ok) {
      cars += 1;
      rows += res.rows;
      continue;
    }
    errors.push(`${names.get(wpCarId) ?? `modelo #${wpCarId}`}: ${res.message}`);
    if (res.config) break;
  }
  const error = errors.length > 0 ? errors.join(" · ") : null;
  await prisma.conditionSettings.update({
    where: { id: 1 },
    // Restaurada del todo: la próxima vez que se prenda, el "antes" es la tabla de ese momento.
    data: { webRatesError: error, ...(error ? {} : { webRatesRuleSince: null }) },
  });
  return { cars, rows, error };
}
