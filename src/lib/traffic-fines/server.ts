import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput, formatTime, mendozaWallTimeToUtc } from "@/lib/datetime";
import { keyToDate } from "@/lib/rooms/dates";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { queryCiudadByPlate } from "@/lib/traffic-fines/ciudad";
import type { ParsedFine } from "@/lib/traffic-fines/ciudad-parse";
import { MONTHLY_JURISDICTIONS } from "@/lib/traffic-fines/jurisdictions";
import { matchFine, middayOf, type FineRentalCandidate } from "@/lib/traffic-fines/match";
import { splitPlate } from "@/lib/traffic-fines/plate";
import { monthKeyOf } from "@/lib/traffic-fines/status";

/** Nombre congelado de lo que carga la consulta automática. */
export const FINE_AUTO_AUTHOR = "Andes (consulta automática)";

/** Una consulta automática "en curso" vence a los 30 minutos (la corrida se cortó). */
const RUNNING_TTL_MS = 30 * 60 * 1000;
/** Una consulta automática con error se reintenta sola al día siguiente. */
const ERROR_RETRY_MS = 24 * 60 * 60 * 1000;
/** Desde qué hora de Mendoza corre la consulta del mes. */
const MONTHLY_RUN_HOUR = "07:00";
/** Pausa entre patentes, para no cargar el portal del municipio. */
const PAUSE_BETWEEN_PLATES_MS = 1500;
/** Margen alrededor de la multa para traer reservas candidatas (una devolución tardía cae igual). */
const CANDIDATE_MARGIN_MS = 20 * 24 * 60 * 60 * 1000;

const RENTAL_FOR_MATCH = {
  id: true,
  status: true,
  startAt: true,
  endAt: true,
  vehicleId: true,
  clientName: true,
  inspections: { select: { type: true, createdAt: true, returnedAt: true, vehicleId: true } },
} satisfies Prisma.RentalSelect;

type RentalForMatch = Prisma.RentalGetPayload<{ select: typeof RENTAL_FOR_MATCH }>;

function toCandidate(r: RentalForMatch): FineRentalCandidate {
  const handover = r.inspections.find((i) => i.type === "handover");
  const ret = r.inspections.find((i) => i.type === "return_");
  return {
    id: r.id,
    status: r.status,
    startAt: r.startAt,
    endAt: r.endAt,
    handoverAt: handover?.createdAt ?? null,
    returnedAt: ret ? (ret.returnedAt ?? ret.createdAt) : null,
  };
}

/** ¿Este auto estuvo en esta reserva? (el de la reserva, o el que se entregó). */
function rentalUsedVehicle(r: RentalForMatch, vehicleId: string): boolean {
  return r.vehicleId === vehicleId || r.inspections.some((i) => i.vehicleId === vehicleId);
}

async function rentalsAround(vehicleIds: string[], from: Date, to: Date): Promise<RentalForMatch[]> {
  if (vehicleIds.length === 0) return [];
  return prisma.rental.findMany({
    where: {
      status: { in: ["active", "finished"] },
      OR: [{ vehicleId: { in: vehicleIds } }, { inspections: { some: { vehicleId: { in: vehicleIds } } } }],
      startAt: { lte: new Date(to.getTime() + CANDIDATE_MARGIN_MS) },
      endAt: { gte: new Date(from.getTime() - CANDIDATE_MARGIN_MS) },
    },
    select: RENTAL_FOR_MATCH,
    orderBy: { startAt: "asc" },
  });
}

/** Reserva que tenía el auto cuando se hizo la multa (null si ninguna o más de una). */
export async function matchRentalForFine(
  vehicleId: string,
  occurredAt: Date,
  hasTime: boolean,
  now = new Date(),
): Promise<{ rentalId: string | null; candidates: string[] }> {
  const rentals = (await rentalsAround([vehicleId], occurredAt, occurredAt)).filter((r) => rentalUsedVehicle(r, vehicleId));
  return matchFine({ occurredAt, hasTime }, rentals.map(toCandidate), now);
}

export function occurredAtFrom(dateKey: string, time: string | null): { occurredAt: Date; hasTime: boolean } {
  return time
    ? { occurredAt: mendozaWallTimeToUtc(`${dateKey}T${time}`), hasTime: true }
    : { occurredAt: middayOf(dateKey), hasTime: false };
}

/** Alta o actualización de una multa que trajo la consulta automática. Devuelve si es nueva. */
async function saveAutoFine(vehicleId: string, jurisdiction: string, f: ParsedFine, now: Date): Promise<boolean> {
  const existing = await prisma.trafficFine.findUnique({
    where: { jurisdiction_actaNumber: { jurisdiction, actaNumber: f.actaNumber } },
    select: { id: true },
  });
  if (existing) {
    await prisma.trafficFine.update({
      where: { id: existing.id },
      data: { lastSeenAt: now, ...(f.amount != null ? { amount: f.amount } : {}), rawData: f.raw },
    });
    return false;
  }
  const { occurredAt, hasTime } = occurredAtFrom(f.dateKey, f.time);
  const { rentalId } = await matchRentalForFine(vehicleId, occurredAt, hasTime, now);
  await prisma.trafficFine.create({
    data: {
      vehicleId,
      jurisdiction,
      actaNumber: f.actaNumber,
      occurredAt,
      hasTime,
      place: f.place,
      description: f.description,
      amount: f.amount,
      source: "auto",
      rentalId,
      rawData: f.raw,
      createdByName: FINE_AUTO_AUTHOR,
      lastSeenAt: now,
    },
  });
  return true;
}

/** Autos que se consultan: los no archivados con patente argentina válida. */
async function platesToCheck() {
  const vehicles = await prisma.vehicle.findMany({
    where: { archivedAt: null },
    select: { id: true, plate: true },
    orderBy: { plate: "asc" },
  });
  return vehicles.map((v) => ({ ...v, parts: splitPlate(v.plate) })).filter((v) => v.parts != null);
}

/**
 * Reserva la consulta automática del mes (fila `running`). Devuelve el id de
 * la fila, o null si ya hay una hecha, en curso o con error reciente (salvo
 * `force`, que solo pisa una hecha o con error, nunca una en curso).
 */
export async function claimCiudadCheck(
  monthKey: string,
  actor: { id: string | null; name: string },
  opts: { force?: boolean; now?: Date } = {},
): Promise<string | null> {
  const now = opts.now ?? new Date();
  const month = keyToDate(monthKey);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${74_251_001})`;
    const row = await tx.trafficFineCheck.findUnique({ where: { month_jurisdiction: { month, jurisdiction: "ciudad" } } });
    const data = {
      source: "auto" as const,
      state: "running",
      foundCount: 0,
      detail: null,
      error: null,
      checkedById: actor.id,
      checkedByName: actor.name,
      startedAt: now,
      finishedAt: null,
    };
    if (!row) return (await tx.trafficFineCheck.create({ data: { month, jurisdiction: "ciudad", ...data } })).id;
    const stillRunning = row.state === "running" && now.getTime() - row.startedAt.getTime() < RUNNING_TTL_MS;
    if (stillRunning) return null;
    const retryableError = row.state === "error" && now.getTime() - (row.finishedAt ?? row.startedAt).getTime() >= ERROR_RETRY_MS;
    const expiredRun = row.state === "running";
    if (!opts.force && !retryableError && !expiredRun) return null;
    await tx.trafficFineCheck.update({ where: { id: row.id }, data });
    return row.id;
  });
}

/** Corre la consulta de Ciudad para toda la flota y cierra la fila reservada. */
export async function runCiudadCheck(checkId: string, now = new Date()): Promise<void> {
  const vehicles = await platesToCheck();
  let found = 0;
  const failed: string[] = [];
  for (const [i, v] of vehicles.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_BETWEEN_PLATES_MS));
    try {
      const fines = await queryCiudadByPlate(v.parts!);
      for (const f of fines) {
        if (await saveAutoFine(v.id, "ciudad", f, now)) found++;
      }
    } catch (e) {
      failed.push(`${v.plate}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const error =
    vehicles.length === 0
      ? "No hay autos con patente válida para consultar."
      : failed.length > 0
        ? `No se pudieron consultar ${failed.length} de ${vehicles.length} patentes:\n${failed.join("\n")}`
        : null;
  await prisma.trafficFineCheck.update({
    where: { id: checkId },
    data: {
      state: error ? "error" : "done",
      foundCount: found,
      detail: `${vehicles.length - failed.length} de ${vehicles.length} patentes consultadas`,
      error,
      finishedAt: new Date(),
    },
  });
}

/**
 * Consulta mensual automática (la llama el cron de `/api/sync`): desde las
 * 07:00 del día que sea, si este mes todavía no se hizo (o falló hace más de
 * un día). Devuelve si arrancó una corrida.
 */
export async function maybeRunMonthlyFineCheck(now = new Date()): Promise<boolean> {
  if (formatTime(now) < MONTHLY_RUN_HOUR) return false;
  const monthKey = monthKeyOf(formatDateInput(now));
  const checkId = await claimCiudadCheck(monthKey, { id: null, name: FINE_AUTO_AUTHOR }, { now });
  if (!checkId) return false;
  try {
    await runCiudadCheck(checkId, now);
  } catch (e) {
    await prisma.trafficFineCheck.update({
      where: { id: checkId },
      data: { state: "error", error: e instanceof Error ? e.message : String(e), finishedAt: new Date() },
    });
  }
  return true;
}

// ---------------------------------------------------------------------------
// Pantalla y alertas
// ---------------------------------------------------------------------------

const FINE_INCLUDE = {
  vehicle: { select: { id: true, plate: true, name: true, brand: true, model: true } },
  rental: { select: { id: true, clientName: true, clientPhone: true, startAt: true, endAt: true } },
} satisfies Prisma.TrafficFineInclude;

export type FineView = Prisma.TrafficFineGetPayload<{ include: typeof FINE_INCLUDE }> & {
  /** Reservas posibles cuando el cruce no pudo elegir una. */
  candidates: { id: string; label: string }[];
  /** Reservas de ese auto alrededor de la fecha, para elegir a mano. */
  rentalOptions: { id: string; label: string }[];
};

function rentalOptionLabel(r: RentalForMatch & { clientName: string }): string {
  return `${r.clientName} · ${formatDateInput(r.startAt).split("-").reverse().join("/")} → ${formatDateInput(r.endAt).split("-").reverse().join("/")}`;
}

export async function getFines(where: Prisma.TrafficFineWhereInput = {}, now = new Date()): Promise<FineView[]> {
  const fines = await prisma.trafficFine.findMany({
    where,
    include: FINE_INCLUDE,
    orderBy: { occurredAt: "desc" },
    take: 300,
  });
  if (fines.length === 0) return [];
  const times = fines.map((f) => f.occurredAt.getTime());
  const rentals = await rentalsAround(
    [...new Set(fines.map((f) => f.vehicleId))],
    new Date(Math.min(...times)),
    new Date(Math.max(...times)),
  );
  return fines.map((f) => {
    const own = rentals.filter((r) => rentalUsedVehicle(r, f.vehicleId));
    const t = f.occurredAt.getTime();
    const near = own.filter((r) => r.startAt.getTime() <= t + CANDIDATE_MARGIN_MS && r.endAt.getTime() >= t - CANDIDATE_MARGIN_MS);
    const { candidates } = f.rentalId ? { candidates: [] as string[] } : matchFine(f, own.map(toCandidate), now);
    const byId = new Map(own.map((r) => [r.id, r]));
    return {
      ...f,
      candidates: candidates.map((id) => ({ id, label: rentalOptionLabel(byId.get(id)!) })),
      rentalOptions: near.map((r) => ({ id: r.id, label: rentalOptionLabel(r) })),
    };
  });
}

export type MonthlyReviewRow = {
  key: string;
  label: string;
  check: {
    state: string;
    source: "auto" | "manual";
    foundCount: number;
    detail: string | null;
    error: string | null;
    checkedByName: string;
    startedAt: Date;
    finishedAt: Date | null;
  } | null;
};

export async function getMonthlyReview(monthKey: string): Promise<MonthlyReviewRow[]> {
  const checks = await prisma.trafficFineCheck.findMany({ where: { month: keyToDate(monthKey) } });
  const byKey = new Map(checks.map((c) => [c.jurisdiction, c]));
  return MONTHLY_JURISDICTIONS.map((j) => {
    const c = byKey.get(j.key);
    return {
      key: j.key,
      label: j.label,
      check: c
        ? {
            state: c.state,
            source: c.source,
            foundCount: c.foundCount,
            detail: c.detail,
            error: c.error,
            checkedByName: c.checkedByName,
            startedAt: c.startedAt,
            finishedAt: c.finishedAt,
          }
        : null,
    };
  });
}

/** Patentes de la flota para copiar en los portales (incluye las que no son patentes argentinas válidas). */
export async function getFleetPlates() {
  const vehicles = await prisma.vehicle.findMany({
    where: { archivedAt: null },
    select: { id: true, plate: true, name: true, brand: true, model: true },
    orderBy: { plate: "asc" },
  });
  return vehicles.map((v) => ({ id: v.id, plate: v.plate, label: vehicleLabelWithPlate(v), valid: splitPlate(v.plate) != null }));
}

/** Alertas del Home: multas nuevas y la revisión del mes que falta. */
export async function getFineAlerts(now = new Date()) {
  const monthKey = monthKeyOf(formatDateInput(now));
  const [pending, review] = await Promise.all([
    prisma.trafficFine.findMany({
      where: { status: "pending" },
      include: FINE_INCLUDE,
      orderBy: { occurredAt: "desc" },
    }),
    getMonthlyReview(monthKey),
  ]);
  const missing = review.filter((r) => r.check?.state !== "done").map((r) => r.label);
  return { pending, monthKey, missingReview: missing, reviewTotal: review.length };
}
