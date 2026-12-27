import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { isSeasonActiveOn } from "@/lib/sync/rates";
import { addDaysToKey } from "./manual";

/**
 * Flota propia para la Comparación y las alertas (v137, mejora 3 del spec de
 * alertas). Pura, testeada en `__tests__/fleet.test.ts`.
 *
 * - "Nosotros" de una vista = tarifa de VikRentCar para los días de esa vista,
 *   con temporadas: `dailyRate` (`currentDayRate`) es la de HOY (ya trae el % de la
 *   temporada vigente hoy), así que se "des-aplica" el multiplicador de hoy y
 *   se aplica el de cada día — mismo criterio que el presupuestador del
 *   Calendario y el bot (`estimateQuoteTotal`).
 * - Ocupación = autos propios de la categoría con una reserva que bloquea en
 *   esos días, sobre el total de autos propios de la categoría.
 */

export type SeasonRow = { fromSeconds: number; toSeconds: number; year: number | null; diffPercent: number; carIds: number[] };

/** Mediodía de Mendoza de un día: lejos de los bordes, para decidir la temporada de ese día. */
function dayInstant(key: string): Date {
  return mendozaWallTimeToUtc(`${key}T12:00`);
}

export function seasonMultiplier(seasons: SeasonRow[], wpCarId: number | null, day: Date): number {
  if (wpCarId == null) return 1;
  let m = 1;
  for (const s of seasons) {
    if (!s.carIds.includes(wpCarId)) continue;
    if (!isSeasonActiveOn({ from: s.fromSeconds, to: s.toSeconds, year: s.year }, day)) continue;
    m *= 1 + s.diffPercent / 100;
  }
  return m;
}

/** Días ("YYYY-MM-DD") de la ventana de una vista: desde el retiro, `days` días. */
export function windowDayKeys(targetKey: string, days: number): string[] {
  return Array.from({ length: Math.max(1, days) }, (_, i) => addDaysToKey(targetKey, i));
}

/** Tarifa por día promedio de un auto en esos días, con temporadas. null sin tarifa. */
export function rateForDays(
  vehicle: { dailyRate: number | null; wpCarId: number | null },
  seasons: SeasonRow[],
  dayKeys: string[],
  now: Date,
): number | null {
  if (vehicle.dailyRate == null || dayKeys.length === 0) return null;
  const today = seasonMultiplier(seasons, vehicle.wpCarId, now);
  if (today <= 0) return null;
  const base = vehicle.dailyRate / today;
  const total = dayKeys.reduce((acc, k) => acc + base * seasonMultiplier(seasons, vehicle.wpCarId, dayInstant(k)), 0);
  return Math.round(total / dayKeys.length);
}

export type Occupancy = {
  total: number;
  free: number;
  /** % ocupado (0–100, entero). */
  pct: number;
  /** Días considerados: retiro y devolución ("YYYY-MM-DD"). */
  fromKey: string;
  toKey: string;
};

/**
 * Ocupación de un grupo de autos entre el retiro (`targetKey`, 00:00 Mendoza,
 * o ahora si ya pasó) y la devolución (`targetKey` + `days`). Un auto está
 * ocupado si alguna reserva que bloquea se superpone con ese rango. null si
 * el grupo no tiene autos (no se inventa un %).
 */
export function fleetOccupancy(
  vehicleIds: string[],
  rentals: { vehicleId: string | null; startAt: Date; endAt: Date }[],
  opts: { targetKey: string; days: number; now: Date },
): Occupancy | null {
  if (vehicleIds.length === 0) return null;
  const toKey = addDaysToKey(opts.targetKey, Math.max(1, opts.days));
  const startMs = Math.max(mendozaWallTimeToUtc(`${opts.targetKey}T00:00`).getTime(), opts.now.getTime());
  const endMs = mendozaWallTimeToUtc(`${toKey}T00:00`).getTime();
  const ids = new Set(vehicleIds);
  const busy = new Set<string>();
  for (const r of rentals) {
    if (!r.vehicleId || !ids.has(r.vehicleId)) continue;
    if (r.startAt.getTime() < endMs && r.endAt.getTime() > startMs) busy.add(r.vehicleId);
  }
  const total = ids.size;
  return {
    total,
    free: total - busy.size,
    pct: Math.round((busy.size / total) * 100),
    fromKey: opts.targetKey,
    toKey,
  };
}
