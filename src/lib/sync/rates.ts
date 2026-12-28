/**
 * Cálculo de la tarifa por día del auto a partir de los datos de VikRentCar.
 * Lógica pura (sin DB) para testearla y compartirla. Ver docs/wordpress-mapping.md.
 *
 * Tarifa vigente = base(1 día) × ∏(1 + %/100) de las temporadas activas hoy que
 * apliquen a ese modelo. Las temporadas guardan `from`/`to` como segundos dentro
 * del año (día del año × 86400) y opcionalmente fijan un `year`.
 */
import { APP_TIME_ZONE, mendozaWallTimeToUtc, formatDateInput } from "@/lib/datetime";
import type { RawSeason } from "./types";

/** Parsea el formato de VikRentCar `-8-,-25-,-5-,` → [8, 25, 5]. */
export function parseIdCars(raw: string | null): number[] {
  if (!raw) return [];
  return Array.from(raw.matchAll(/-(\d+)-/g), (m) => Number(m[1]));
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Día del año (1 = 1 de enero) para una fecha Y/M/D. */
function dayOfYear(y: number, m: number, d: number): number {
  const days = [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let doy = d;
  for (let i = 0; i < m - 1; i++) doy += days[i];
  return doy;
}

const YEAR_DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Un día, ya ubicado en el año (`secondsIntoYear`). */
export type YearDay = { year: number; seconds: number };

/**
 * Año y "segundos dentro del año" de un instante, en hora de Mendoza. Espeja
 * cómo VikRentCar codifica los rangos de temporada: (díaDelAño − 1) × 86400.
 */
export function secondsIntoYear(now: Date): YearDay {
  const parts = YEAR_DAY_FMT.formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = get("year");
  const seconds = (dayOfYear(year, get("month"), get("day")) - 1) * 86_400;
  return { year, seconds };
}

/** 29 de febrero a las 00:00, en "segundos dentro del año" de un año bisiesto. */
const LEAP_DAY_S = 59 * 86_400;

/**
 * Años bisiestos (v268): el wp-admin de VikRentCar guarda las temporadas que
 * arrancan después del 29/02 con un día menos, y al cobrar las corre un día
 * para adelante (`applySeasonalPrices`: si el inicio cae después del 29/02 del
 * año del retiro, suma 86400 al inicio y al fin). Andes hace lo mismo para
 * cotizar igual que la web. Las que arrancan hasta el 29/02 no se corren.
 */
function leapShift(season: Pick<SeasonWindow, "from">, fromYear: number): number {
  return isLeap(fromYear) && season.from > LEAP_DAY_S ? 86_400 : 0;
}

/** Ventana mínima de una temporada para chequear vigencia / convertir a fechas. */
type SeasonWindow = { from: number; to: number; year: number | null };

/** Resultado de evaluar una temporada en un día puntual. */
type SeasonMatch = { active: boolean; fromYear: number };

/**
 * ¿Está vigente `season` el día `day`? Recibe el día ya ubicado en el año: quien
 * recorre muchas temporadas lo calcula una sola vez (v297). Si `season.to < season.from`, la
 * temporada **cruza fin de año** (ej. 1-dic a 31-ene: `from` ≈ día 335,
 * `to` ≈ día 31, un valor menor) — vigente tanto en su "cola" (diciembre,
 * mismo año que `day`) como en su "cabeza" (enero, el año siguiente al de
 * `from`). `fromYear` siempre identifica el año de `from` (el año "de
 * arranque" de esa ocurrencia), aunque `day` caiga del lado de enero.
 */
function matchSeason(season: SeasonWindow, { year, seconds }: YearDay): SeasonMatch {
  // En un bisiesto, la temporada corrida un día equivale a mirar el día anterior.
  const shifted = seconds - leapShift(season, year);
  if (season.from <= season.to) {
    const active =
      (season.year == null || season.year === year) && shifted >= season.from && shifted <= season.to;
    return { active, fromYear: year };
  }
  // Cruza fin de año: `day` cae en la cola (diciembre) o en la cabeza (enero).
  // La cabeza (enero) nunca se corre: VikRentCar solo corre si el inicio es del año del retiro.
  if (shifted >= season.from) {
    return { active: season.year == null || season.year === year, fromYear: year };
  }
  if (seconds <= season.to) {
    const fromYear = year - 1;
    return { active: season.year == null || season.year === fromYear, fromYear };
  }
  return { active: false, fromYear: year };
}

/**
 * Tarifa por 1 día vigente hoy para un modelo (`idcar`). `null` si no hay tarifa
 * base cargada. Aplica las temporadas activas que incluyan el modelo.
 */
export function computeDailyRate(
  base: number | null,
  seasons: RawSeason[],
  idcar: number,
  now: Date,
): number | null {
  if (base == null || !Number.isFinite(base)) return null;
  const day = secondsIntoYear(now);
  let multiplier = 1;
  for (const s of seasons) {
    if (!s.idcars.includes(idcar)) continue;
    if (!matchSeason({ from: s.from, to: s.to, year: s.year }, day).active) continue;
    multiplier *= 1 + s.diffPercent / 100;
  }
  return Math.round(base * multiplier);
}

/** ¿Está vigente `season` el día `now` (cualquier año si `season.year` es null)? */
export function isSeasonActiveOn(season: SeasonWindow, now: Date): boolean {
  return matchSeason(season, secondsIntoYear(now)).active;
}

/**
 * Año de inicio (`from`) de la vigencia de `season` el día `day` (o ya ubicado en el año, para recorrer muchas), o `null` si
 * no está vigente ese día — el "año ancla" correcto para pasarle a
 * `seasonDateRange`, incluso cuando `day` cae del lado de enero de una
 * temporada que cruza fin de año (ahí el año de `day` es el de `to`, uno más
 * que el de `from`).
 */
export function seasonFromYear(season: SeasonWindow, day: Date | YearDay): number | null {
  const match = matchSeason(season, day instanceof Date ? secondsIntoYear(day) : day);
  return match.active ? match.fromYear : null;
}

/**
 * Traduce el rango `from`/`to` (segundos dentro del año) de una temporada a
 * fechas calendario reales ("YYYY-MM-DD", hora de Mendoza), a partir del año
 * de `from` (`year`) — el inverso de `secondsIntoYear`. Como `from`/`to` son
 * siempre límites de día completo, sumar los segundos a la medianoche del 1°
 * de enero cae directo en el día correcto; en un año bisiesto, las que
 * arrancan después del 29/02 se corren un día como en VikRentCar (`leapShift`). Si
 * `to < from` (cruza fin de año), `to` se cuenta desde el 1° de enero del año
 * SIGUIENTE a `year`.
 */
export function seasonDateRange(
  season: Pick<SeasonWindow, "from" | "to">,
  year: number,
): { start: string; end: string } {
  const jan1 = mendozaWallTimeToUtc(`${year}-01-01T00:00`);
  const shift = leapShift(season, year);
  const start = formatDateInput(new Date(jan1.getTime() + (season.from + shift) * 1000));
  const wraps = season.to < season.from;
  const endJan1 = wraps ? mendozaWallTimeToUtc(`${year + 1}-01-01T00:00`) : jan1;
  const end = formatDateInput(new Date(endJan1.getTime() + (season.to + (wraps ? 0 : shift)) * 1000));
  return { start, end };
}
