/**
 * Precios en dólares (v267): lógica pura, sin `server-only` (la usa también
 * la pantalla en el celular).
 *
 * Cada día del año cae en una de cuatro categorías: el mes dice si es
 * temporada alta o baja (`PricingYear.highMonths`) y un fin de semana largo
 * marcado (`PricingSpecialDay`) lo pasa a "especial". Lo que no está marcado
 * es baja base. Los precios se cargan en dólares enteros y en pesos se
 * redondean a $1.000 con el dólar de precios.
 *
 * Las fechas son "YYYY-MM-DD" (fechas puras, sin hora ni zona).
 */

export type PriceCategory = "lowBase" | "lowSpecial" | "highBase" | "highSpecial";

export const PRICE_CATEGORIES: PriceCategory[] = ["highBase", "highSpecial", "lowBase", "lowSpecial"];

export const CATEGORY_LABELS: Record<PriceCategory, string> = {
  highBase: "Alta base",
  highSpecial: "Alta especial",
  lowBase: "Baja base",
  lowSpecial: "Baja especial",
};

/** Meses de temporada alta que pidió el dueño (v267): ene, feb, mar, jul, oct, nov y dic. */
export const DEFAULT_HIGH_MONTHS = [1, 2, 3, 7, 10, 11, 12];

export const MONTH_LABELS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Hasta cuántos meses adelante deja reservar la web (`maxdate = +12m` en VikRentCar). */
export const BOOKING_HORIZON_MONTHS = 12;

/** Los pesos se redondean a $1.000. */
export const ARS_ROUNDING = 1000;

/** Tope razonable de un precio por día en dólares (para atajar un cero de más). */
export const MAX_USD_PRICE = 10_000;

export type ModelUsdPrices = Record<PriceCategory, number | null>;

export type PricingCalendar = {
  /** Año → meses de temporada alta (1–12). Un año que no está, no tiene calendario. */
  highMonthsByYear: Map<number, number[]>;
  /** Días de fin de semana largo ("YYYY-MM-DD"). */
  specialDays: Set<string>;
};

/** Categoría de un día, o null si su año no tiene calendario cargado. */
export function categoryForDay(key: string, calendar: PricingCalendar): PriceCategory | null {
  const year = Number(key.slice(0, 4));
  const months = calendar.highMonthsByYear.get(year);
  if (!months) return null;
  const high = months.includes(Number(key.slice(5, 7)));
  const special = calendar.specialDays.has(key);
  if (high) return special ? "highSpecial" : "highBase";
  return special ? "lowSpecial" : "lowBase";
}

/** Pesos redondeados a $1.000 (la mitad redondea para arriba). */
export function roundArs(n: number): number {
  return Math.round(n / ARS_ROUNDING) * ARS_ROUNDING;
}

/** Precio en pesos de un precio en dólares. null sin precio o sin dólar. */
export function usdToArs(usd: number | null, rate: number | null): number | null {
  if (usd == null || rate == null || !(rate > 0)) return null;
  return roundArs(usd * rate);
}

/** Precio de 1 día en pesos de un modelo un día dado. null si falta algo. */
export function dayPriceArs(
  prices: ModelUsdPrices,
  key: string,
  calendar: PricingCalendar,
  rate: number | null,
): { category: PriceCategory | null; usd: number | null; ars: number | null } {
  const category = categoryForDay(key, calendar);
  const usd = category ? prices[category] : null;
  return { category, usd, ars: usdToArs(usd, rate) };
}

/** Valida un precio en dólares tipeado: "" → null; si no, entero entre 1 y el tope. */
export function parseUsdPrice(raw: string): { value: number | null } | { error: string } {
  const text = raw.trim().replace(/^US\$\s*/i, "").replace(/\s/g, "");
  if (text === "") return { value: null };
  if (!/^\d+$/.test(text)) return { error: "Los precios en dólares van sin decimales" };
  const value = Number(text);
  if (value < 1) return { error: "El precio tiene que ser mayor a cero" };
  if (value > MAX_USD_PRICE) return { error: `El precio no puede pasar de US$ ${MAX_USD_PRICE.toLocaleString("es-AR")}` };
  return { value };
}

/** Valida un dólar tipeado a mano ("1.705", "1705,50"): pesos por 1 USD. */
export function parseFxRate(raw: string): { value: number } | { error: string } {
  const text = raw.trim().replace(/^\$\s*/, "").replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { error: "Escribí el valor en pesos, por ejemplo 1.705" };
  const value = Number(text);
  if (!(value >= 1 && value < 1_000_000)) return { error: "El valor del dólar no es válido" };
  return { value };
}

/** Avisos de un modelo con precios raros (no frenan el guardado). */
export function priceWarnings(prices: ModelUsdPrices): string[] {
  const out: string[] = [];
  const missing = PRICE_CATEGORIES.filter((c) => prices[c] == null);
  if (missing.length > 0 && missing.length < PRICE_CATEGORIES.length) {
    out.push(`Falta ${missing.map((c) => CATEGORY_LABELS[c].toLowerCase()).join(", ")}`);
  }
  const { lowBase, lowSpecial, highBase, highSpecial } = prices;
  if (lowBase != null && highBase != null && highBase < lowBase) out.push("Alta base más barata que baja base");
  if (lowBase != null && lowSpecial != null && lowSpecial < lowBase) out.push("Baja especial más barata que baja base");
  if (highBase != null && highSpecial != null && highSpecial < highBase) out.push("Alta especial más barata que alta base");
  return out;
}

/** "YYYY-MM-DD" + n días. */
export function addDaysKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" + n meses, mismo día (o el último del mes si no existe). */
export function addMonthsKey(key: string, months: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

export type CoverageWarning =
  | { kind: "missingYear"; year: number }
  | { kind: "noSpecialDays"; year: number }
  | { kind: "missingPrices"; models: string[] };

/**
 * Qué falta para cubrir lo que se puede reservar en la web (hoy + 12 meses):
 * años sin calendario, años sin fines de semana largos y modelos sin los
 * cuatro precios.
 */
export function coverageWarnings(
  todayKey: string,
  calendar: PricingCalendar,
  models: { name: string; prices: ModelUsdPrices }[],
): CoverageWarning[] {
  const out: CoverageWarning[] = [];
  const firstYear = Number(todayKey.slice(0, 4));
  const lastYear = Number(addMonthsKey(todayKey, BOOKING_HORIZON_MONTHS).slice(0, 4));
  for (let year = firstYear; year <= lastYear; year++) {
    if (!calendar.highMonthsByYear.has(year)) out.push({ kind: "missingYear", year });
    // El año en curso puede no tener más feriados por delante: solo se avisan los siguientes.
    else if (year > firstYear && ![...calendar.specialDays].some((k) => k.startsWith(`${year}-`))) {
      out.push({ kind: "noSpecialDays", year });
    }
  }
  const incomplete = models.filter((m) => PRICE_CATEGORIES.some((c) => m.prices[c] == null)).map((m) => m.name);
  if (incomplete.length > 0) out.push({ kind: "missingPrices", models: incomplete });
  return out;
}

export type SpecialRun = { from: string; to: string; label: string | null; days: number };

/**
 * Agrupa los días de fin de semana largo en tramos de días seguidos con el
 * mismo nombre, para mostrarlos como "Carnaval: 05/02 al 09/02".
 */
export function groupSpecialRuns(days: { key: string; label: string | null }[]): SpecialRun[] {
  const sorted = [...days].sort((a, b) => a.key.localeCompare(b.key));
  const runs: SpecialRun[] = [];
  for (const d of sorted) {
    const last = runs[runs.length - 1];
    if (last && addDaysKey(last.to, 1) === d.key && last.label === d.label) {
      last.to = d.key;
      last.days += 1;
    } else {
      runs.push({ from: d.key, to: d.key, label: d.label, days: 1 });
    }
  }
  return runs;
}

/** Días entre dos fechas, ambas incluidas. Vacío si `to` es anterior a `from`. */
export function daysInRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to; k = addDaysKey(k, 1)) out.push(k);
  return out;
}
