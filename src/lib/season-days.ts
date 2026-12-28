/**
 * Temporadas de VikRentCar por día (v206): puras y sin `server-only`, así las
 * usa también el alta de una reserva en el celular para cotizar al instante.
 * `src/lib/calendar.ts` las reexporta.
 */
import { seasonDateRange, seasonFromYear, secondsIntoYear } from "@/lib/sync/rates";

export type CalendarColumnSeason = {
  diffPercent: number;
  /** Rango completo de la temporada ("YYYY-MM-DD"), no solo este día — para el tooltip. */
  from: string;
  to: string;
};

/** Fila cruda de `SeasonRate` tal como llega de la base. `carIds` es opcional
 *  porque `seasonsForDay` (fleet-wide) no lo necesita — solo lo usa
 *  `seasonsForDayAndCar`. */
export type SeasonRateRow = {
  fromSeconds: number;
  toSeconds: number;
  year: number | null;
  diffPercent: number;
  carIds?: number[];
};

/**
 * Temporadas vigentes un día puntual, a partir de las filas crudas de
 * `SeasonRate` — **sin filtrar por auto** (fleet-wide): es lo que alimenta el
 * marcador visual del encabezado ("temporada con aumento" sobre la columna),
 * donde no importa a qué modelo puntual aplica cada una. Pura y testeable —
 * separada de `getCalendarData`.
 */
export function seasonsForDay(seasonRates: SeasonRateRow[], day: Date): CalendarColumnSeason[] {
  const yearDay = secondsIntoYear(day);
  return seasonRates.flatMap((s) => {
    const fromYear = seasonFromYear({ from: s.fromSeconds, to: s.toSeconds, year: s.year }, yearDay);
    if (fromYear == null) return [];
    const range = seasonDateRange({ from: s.fromSeconds, to: s.toSeconds }, fromYear);
    return [{ diffPercent: Number(s.diffPercent), from: range.start, to: range.end }];
  });
}

/**
 * Temporadas vigentes un día puntual **para un auto puntual** (filtra por
 * `wpCarId`, mismo criterio que `computeDailyRate` en src/lib/sync/rates.ts)
 * — a diferencia de `seasonsForDay`, esto sí importa para calcular plata: dos
 * autos pueden tener temporadas distintas el mismo día. `[]` si el auto no
 * tiene `wpCarId` mapeado (no hay forma de saber si le aplica alguna).
 */
export function seasonsForDayAndCar(
  seasonRates: SeasonRateRow[],
  day: Date,
  wpCarId: number | null,
): CalendarColumnSeason[] {
  if (wpCarId == null) return [];
  const yearDay = secondsIntoYear(day);
  return seasonRates.flatMap((s) => {
    if (!(s.carIds ?? []).includes(wpCarId)) return [];
    const fromYear = seasonFromYear({ from: s.fromSeconds, to: s.toSeconds, year: s.year }, yearDay);
    if (fromYear == null) return [];
    const range = seasonDateRange({ from: s.fromSeconds, to: s.toSeconds }, fromYear);
    return [{ diffPercent: Number(s.diffPercent), from: range.start, to: range.end }];
  });
}
