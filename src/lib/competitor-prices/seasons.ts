/**
 * Temporada alta (v142, mejora 7 del spec de alertas): períodos que se
 * repiten todos los años ("MM-DD" a "MM-DD"; si el inicio es mayor que el
 * fin, cruza el año). Pura, testeada en `__tests__/seasons.test.ts`.
 */

export type SeasonPeriod = { id: string; label: string; fromMonthDay: string; toMonthDay: string };

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** "24/12" (o "24-12", "24/12/2026") → "12-24"; null si no es un día válido. */
export function parseDayMonth(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) return null;
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "12-24" → "24/12". */
export function formatMonthDay(md: string): string {
  const [m, d] = md.split("-");
  return `${d}/${m}`;
}

/** ¿El día ("YYYY-MM-DD") cae en el período? */
export function inSeason(key: string, s: Pick<SeasonPeriod, "fromMonthDay" | "toMonthDay">): boolean {
  const md = key.slice(5, 10);
  return s.fromMonthDay <= s.toMonthDay
    ? md >= s.fromMonthDay && md <= s.toMonthDay
    : md >= s.fromMonthDay || md <= s.toMonthDay;
}

/** Nombres de los períodos en los que cae ese día (en el orden dado). */
export function seasonLabelsFor(key: string | null | undefined, seasons: SeasonPeriod[]): string[] {
  if (!key) return [];
  return seasons.filter((s) => inSeason(key, s)).map((s) => s.label);
}
