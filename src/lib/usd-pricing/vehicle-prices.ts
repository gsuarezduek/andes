/**
 * Los precios de un auto en su ficha (v292), solo para mirar: se cambian en
 * Vehículos → Tarifas → Precios en USD. Puro y testeable; los datos los trae
 * `getVehiclePrices` (`vehicle-prices-server.ts`).
 *
 * Muestra lo que cobra la web, o sea lo **publicado** (con el dólar de esa
 * publicación); si lo cargado en Tarifas es distinto, lo avisa.
 */
import { PRICE_CATEGORIES, categoryForDay, usdToArs, type ModelUsdPrices, type PriceCategory, type PricingCalendar } from "./core";
import type { PublishStatus, PublishedInputs } from "./publish";

export type VehiclePricesNotice =
  /** El modelo no tiene ningún precio en USD cargado. */
  | "none"
  /** Le falta alguno de los cuatro: no se publica. */
  | "incomplete"
  /** Cargados, pero nunca se publicaron: la web cobra otro precio. */
  | "notPublished"
  /** Se publicó, pero lo cargado cambió después. */
  | "changed"
  /** Una publicación (o restauración) sin terminar o con error. */
  | "unfinished";

export type VehiclePricesView = {
  /** Lo que cobra hoy la web por 1 día, en pesos. */
  today: number | null;
  /** Categoría y dólares de hoy; null si no explican el precio de hoy. */
  todayCategory: PriceCategory | null;
  todayUsd: number | null;
  /** Dólar con el que se pasan a pesos los cuatro precios. */
  rate: number | null;
  prices: { category: PriceCategory; usd: number | null; ars: number | null }[];
  notice: VehiclePricesNotice | null;
};

export type VehiclePricesInput = {
  wpCarId: number;
  todayKey: string;
  /** `currentDayRate` del auto. */
  today: number | null;
  /** Lo cargado en Tarifas. */
  loaded: ModelUsdPrices | null;
  /** Meses y fines de semana largos cargados distintos de los publicados. */
  calendarChanged: boolean;
  currentRate: number | null;
  publish: { enabled: boolean; status: PublishStatus; rate: number | null; inputs: PublishedInputs | null } | null;
};

function calendarOf(inputs: PublishedInputs): PricingCalendar {
  return {
    highMonthsByYear: new Map(Object.entries(inputs.years).map(([y, months]) => [Number(y), months])),
    specialDays: new Set(Object.keys(inputs.specialDays)),
  };
}

export function vehiclePricesView(input: VehiclePricesInput): VehiclePricesView {
  const { loaded, publish } = input;
  const inputs = publish?.enabled ? publish.inputs : null;
  const published = inputs?.prices[String(input.wpCarId)] ?? null;
  const shown = published ?? loaded;
  const rate = published ? (publish?.rate ?? null) : input.currentRate;
  const prices = PRICE_CATEGORIES.map((category) => {
    const usd = shown?.[category] ?? null;
    return { category, usd, ars: usdToArs(usd, rate) };
  });

  const missing = PRICE_CATEGORIES.filter((c) => loaded?.[c] == null).length;
  let notice: VehiclePricesNotice | null = null;
  if (published) {
    if (publish?.status !== "ok") notice = "unfinished";
    else if (input.calendarChanged || PRICE_CATEGORIES.some((c) => published[c] !== (loaded?.[c] ?? null))) notice = "changed";
  } else if (missing === PRICE_CATEGORIES.length) notice = "none";
  else notice = missing > 0 ? "incomplete" : "notPublished";

  // Solo se dice «alta base · US$ 50» si eso es lo que da el precio de hoy: si alguien
  // tocó la web a mano, manda lo que cobra. $1 de margen por el redondeo del %.
  const category = published && inputs ? categoryForDay(input.todayKey, calendarOf(inputs)) : null;
  const cell = prices.find((p) => p.category === category);
  const explains = cell?.ars != null && input.today != null && Math.abs(cell.ars - input.today) <= 1;
  return {
    today: input.today,
    todayCategory: explains ? cell.category : null,
    todayUsd: explains ? cell.usd : null,
    rate,
    prices,
    notice,
  };
}
