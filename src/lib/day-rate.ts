/**
 * Precio de 1 día de hoy de un auto (v292). Puro y testeable; los datos los
 * trae `getDayRates` (`day-rate-server.ts`).
 *
 * Se calcula en el momento: precio de 1 día de la tabla de la web
 * (`WpCarRate`, days = 1) × las temporadas vigentes hoy (`SeasonRate`). La
 * copia guardada en `Vehicle.dailyRate` la escribe el sync cada 15 min con la
 * temporada de ese momento: entre una publicación de precios (o la medianoche
 * en que cambia la temporada) y el sync siguiente queda vieja, y como los
 * cotizadores le "des-aplican" la temporada de hoy, todas las cotizaciones
 * salían mal en ese rato. Solo se usa para un auto que no tiene tabla en la
 * web: el de un tercero (tarifa cargada a mano, v272).
 */
import { computeDailyRate } from "@/lib/sync/rates";
import type { SeasonRateRow } from "@/lib/season-days";

export type DayRates = {
  /** Temporadas de la web: las mismas filas tienen que ir al cotizador. */
  seasonRows: (SeasonRateRow & { carIds: number[] })[];
  /** Precio de 1 día sin temporada, por modelo de la web (`wpCarId`). */
  baseByCar: ReadonlyMap<number, number>;
};

/** Lo que hace falta del auto (`dailyRate` puede venir como `Decimal` de Prisma). */
export type RatedVehicle = { wpCarId: number | null; dailyRate: number | { toString(): string } | null };

/** Precio de 1 día del auto el día `now`, con su temporada. null si no tiene tarifa. */
export function currentDayRate(vehicle: RatedVehicle, rates: DayRates, now: Date): number | null {
  const base = vehicle.wpCarId != null ? rates.baseByCar.get(vehicle.wpCarId) : undefined;
  if (base != null && vehicle.wpCarId != null) {
    const seasons = rates.seasonRows.map((s) => ({
      from: s.fromSeconds,
      to: s.toSeconds,
      year: s.year,
      diffPercent: s.diffPercent,
      idcars: s.carIds,
    }));
    return computeDailyRate(base, seasons, vehicle.wpCarId, now);
  }
  return vehicle.dailyRate != null ? Number(vehicle.dailyRate) : null;
}

/** Orden por precio de hoy (sin tarifa, al final); a igual precio conserva el orden que traía. */
export function sortByDayRate<T extends { dayRate: number | null }>(rows: T[], dir: "asc" | "desc"): T[] {
  return [...rows].sort((a, b) => {
    if (a.dayRate == null || b.dayRate == null) return Number(a.dayRate == null) - Number(b.dayRate == null);
    return dir === "asc" ? a.dayRate - b.dayRate : b.dayRate - a.dayRate;
  });
}
