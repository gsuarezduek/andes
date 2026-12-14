/**
 * Vehículos → Tarifas (v220): lo que cobra la web por cada modelo, solo para
 * mirar. Puro y sin `server-only`: lo usa la grilla en el celular.
 *
 * VikRentCar guarda el precio TOTAL de alquilar N días (`dispcost`, copiado en
 * `WpCarRate`) y suma las temporadas (%) día por día sobre el precio por día
 * de ese total. Andes multiplica las temporadas que se superponen, igual que
 * en el resto de los cotizadores (`computeDailyRate`).
 *
 * Sin la tabla de la web (andes-sync < 1.16.0) se usa la tarifa de 1 día de la
 * ficha del auto, como los cotizadores de Andes.
 */
import { seasonsForDayAndCar, type SeasonRateRow } from "@/lib/season-days";
import { estimateRent } from "@/lib/rental-price";
import type { LongRentalTier } from "@/lib/long-rental-discount";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Un modelo de la web (todas las unidades propias con ese `wpCarId`). */
export type RateModel = {
  wpCarId: number;
  name: string;
  units: number;
  isTruck: boolean;
  /** `Vehicle.dailyRate`: tarifa de 1 día de hoy (con la temporada de hoy). */
  dailyRate: number | null;
  /** Precio total por cantidad de días, de la web: `[días, total]`, ordenado. */
  webRates: [number, number][];
};

export type RatesInput = {
  seasonRows: SeasonRateRow[];
  longRentalTiers: LongRentalTier[];
  now: Date;
};

function multiplier(seasonRows: SeasonRateRow[], day: Date, wpCarId: number): number {
  return seasonsForDayAndCar(seasonRows, day, wpCarId).reduce((acc, s) => acc * (1 + s.diffPercent / 100), 1);
}

/** Precio de 1 día sin temporada. null si el modelo no tiene tarifa. */
export function baseDayRate(model: RateModel, input: RatesInput): number | null {
  const one = model.webRates.find(([d]) => d === 1);
  if (one) return one[1];
  if (model.dailyRate == null) return null;
  return model.dailyRate / multiplier(input.seasonRows, input.now, model.wpCarId);
}

/** Lo que sale alquilar 1 día el modelo ese día (con su temporada). */
export function dayPrice(model: RateModel, day: Date, input: RatesInput): number | null {
  const base = baseDayRate(model, input);
  if (base == null) return null;
  return Math.round(base * multiplier(input.seasonRows, day, model.wpCarId));
}

/** ¿Al modelo le aplica alguna temporada ese día? (para pintar la celda) */
export function seasonPercentFor(model: RateModel, day: Date, input: RatesInput): number | null {
  const seasons = seasonsForDayAndCar(input.seasonRows, day, model.wpCarId);
  if (seasons.length === 0) return null;
  const m = seasons.reduce((acc, s) => acc * (1 + s.diffPercent / 100), 1);
  return Math.round((m - 1) * 1000) / 10;
}

/**
 * Total de la web por `days` días desde `start`: el precio por día de la tabla
 * de N días, con la temporada de cada día. null si la web no tiene precio
 * para esa cantidad de días.
 */
export function webTotal(model: RateModel, start: Date, days: number, input: RatesInput): number | null {
  const row = model.webRates.find(([d]) => d === days);
  if (!row) return null;
  const perDay = row[1] / days;
  let total = 0;
  for (let i = 0; i < days; i++) {
    total += perDay * multiplier(input.seasonRows, new Date(start.getTime() + i * DAY_MS), model.wpCarId);
  }
  return Math.round(total);
}

/** Lo que cotizan el bot y los presupuestos de Andes: 1 día × días con temporada − alquiler largo. */
export function andesTotal(model: RateModel, start: Date, days: number, input: RatesInput): number | null {
  const est = estimateRent({
    dailyRate: model.dailyRate,
    wpCarId: model.wpCarId,
    seasonRows: input.seasonRows,
    startAt: start,
    endAt: new Date(start.getTime() + days * DAY_MS),
    now: input.now,
    extraHourPercent: null,
    longRentalTiers: input.longRentalTiers,
  });
  return est?.rent ?? null;
}

export type RateRow = {
  days: number;
  /** Total que cobra la web (null sin la tabla de la web). */
  web: number | null;
  /** Total que cotiza Andes. */
  andes: number | null;
  /** El que se muestra: el de la web si hay, si no el de Andes. */
  total: number | null;
  perDay: number | null;
  /** Andes cotiza distinto que la web (más de $1 por día de diferencia). */
  differs: boolean;
};

/** Cantidades de días que se muestran sin la tabla de la web. */
export const FALLBACK_DAYS = [1, 2, 3, 4, 5, 6, 7, 10, 14, 15, 21, 30];

/** Totales por cantidad de días desde `start` para la ventana del modelo. */
export function rateRows(model: RateModel, start: Date, input: RatesInput, maxDays = 30): RateRow[] {
  const days = model.webRates.length > 0 ? model.webRates.map(([d]) => d).filter((d) => d <= maxDays) : FALLBACK_DAYS;
  return days.map((d) => {
    const web = model.webRates.length > 0 ? webTotal(model, start, d, input) : null;
    const andes = andesTotal(model, start, d, input);
    const total = web ?? andes;
    return {
      days: d,
      web,
      andes,
      total,
      perDay: total != null ? Math.round(total / d) : null,
      differs: web != null && andes != null && Math.abs(web - andes) > d,
    };
  });
}
