/**
 * Presupuestos en dólares (v275). Un presupuesto del Calendario puede ir en
 * pesos o en dólares (`RentalQuote.currency`). En dólares:
 *
 * - el alquiler sugerido sale de los precios en USD de Vehículos → Tarifas
 *   (v267): la suma, día por día, del precio de la categoría de cada día
 *   (alta/baja, base/especial), con la misma regla de día + hora extra que el
 *   sugerido en pesos;
 * - el traslado y los extras de la web están en pesos y se pasan a dólares
 *   con el dólar de precios (no el de Caja);
 * - el resto (alquiler largo, descuento acordado, descuento por medio de
 *   pago) es igual que en pesos, solo cambia la moneda de los montos.
 *
 * Se ofrece solo (marcado por defecto) cuando el retiro es en más días que
 * los del aviso de la web («el precio está fijado en dólares», v273).
 *
 * Pura y sin `server-only`: la usa el presupuestador (Client Component).
 */
import type { Currency } from "@/lib/currency";
import type { WebExtra } from "@/lib/rental-price";
import type { PaymentPriceAdjustment } from "@/lib/quote-price-options";
import type { QuoteDaysBreakdown, QuoteEstimate } from "@/lib/quote-estimate";
import {
  addDaysKey,
  CATEGORY_LABELS,
  categoryForDay,
  roundArs,
  type ModelUsdPrices,
  type PricingCalendar,
  type PriceCategory,
} from "./core";

/** Lo que necesita el presupuestador para cotizar en dólares (serializable). */
export type QuoteUsdPricing = {
  /** Dólar de precios vigente (blue de venta o el fijado a mano); null si no hay. */
  rate: number | null;
  /** Retiros a más de estos días van en dólares por defecto (los del aviso de la web). */
  noticeDays: number;
  /** Hoy en Mendoza, "YYYY-MM-DD". */
  todayKey: string;
  /** Precios en USD por modelo de VikRentCar (`wpCarId`). */
  pricesByCar: Record<number, ModelUsdPrices>;
  highMonthsByYear: Record<number, number[]>;
  specialDays: string[];
};

export const EMPTY_QUOTE_USD_PRICING: QuoteUsdPricing = {
  rate: null,
  noticeDays: 30,
  todayKey: "",
  pricesByCar: {},
  highMonthsByYear: {},
  specialDays: [],
};

/** Aclaración del mensaje de WhatsApp de un presupuesto en dólares (misma idea que el aviso de la web). */
export const USD_QUOTE_NOTE =
  "💱 El precio está fijado en dólares. Si pagás en pesos, se toma la cotización del día en que pagues.";

export function quotePricingCalendar(p: Pick<QuoteUsdPricing, "highMonthsByYear" | "specialDays">): PricingCalendar {
  return {
    highMonthsByYear: new Map(Object.entries(p.highMonthsByYear).map(([y, months]) => [Number(y), months])),
    specialDays: new Set(p.specialDays),
  };
}

/** Días de calendario de `fromKey` a `toKey` ("YYYY-MM-DD"); negativo si `toKey` es antes. */
export function daysBetweenKeys(fromKey: string, toKey: string): number {
  const ms = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return Math.round((ms(toKey) - ms(fromKey)) / 86_400_000);
}

type DayPrice = { key: string; category: PriceCategory; usd: number };

/** Precio en USD de cada día de calendario desde `startKey`, o null si a alguno le falta (año sin calendario o precio sin cargar). */
function dayPrices(
  prices: ModelUsdPrices,
  startKey: string,
  count: number,
  calendar: PricingCalendar,
): DayPrice[] | null {
  const out: DayPrice[] = [];
  for (let i = 0; i < count; i++) {
    const key = addDaysKey(startKey, i);
    const category = categoryForDay(key, calendar);
    const usd = category ? prices[category] : null;
    if (category == null || usd == null) return null;
    out.push({ key, category, usd });
  }
  return out;
}

/**
 * Alquiler sugerido en dólares: mismo criterio que `estimateQuoteTotal` (días
 * completos + horas extra al % de Condiciones sobre el día de la devolución;
 * sin % configurado, el resto se cobra como un día más), pero con el precio en
 * USD de la categoría de cada día. null si el modelo no tiene precios o a algún
 * día le falta el calendario o el precio.
 */
export function estimateQuoteTotalUsd(
  prices: ModelUsdPrices | null | undefined,
  startKey: string,
  breakdown: QuoteDaysBreakdown,
  extraHourPercent: number | null,
  calendar: PricingCalendar,
): QuoteEstimate | null {
  if (!prices) return null;
  const hasExtraCharge = extraHourPercent != null && breakdown.extraHours > 0;
  const fullDays = breakdown.extraHours > 0 && !hasExtraCharge ? breakdown.days + 1 : breakdown.days;
  // El día de la devolución real (el siguiente a los días completos) también tiene que tener precio.
  const days = dayPrices(prices, startKey, hasExtraCharge ? fullDays + 1 : fullDays, calendar);
  if (!days) return null;
  const daysTotal = days.slice(0, fullDays).reduce((sum, d) => sum + d.usd, 0);
  const extraAmount = hasExtraCharge ? days[fullDays]!.usd * (extraHourPercent! / 100) * breakdown.extraHours : 0;
  return { total: Math.round(daysTotal + extraAmount), extraAmount: Math.round(extraAmount) };
}

/** «3 días alta base US$ 50 + 1 día alta especial US$ 70», para explicar el sugerido. null si falta algún precio. */
export function usdDaysSummary(
  prices: ModelUsdPrices | null | undefined,
  startKey: string,
  count: number,
  calendar: PricingCalendar,
): string | null {
  if (!prices || count <= 0) return null;
  const days = dayPrices(prices, startKey, count, calendar);
  if (!days) return null;
  const groups = new Map<PriceCategory, { n: number; usd: number }>();
  for (const d of days) {
    const g = groups.get(d.category) ?? { n: 0, usd: d.usd };
    g.n += 1;
    groups.set(d.category, g);
  }
  return [...groups.entries()]
    .map(([c, g]) => `${g.n} día${g.n === 1 ? "" : "s"} ${CATEGORY_LABELS[c].toLowerCase()} US$ ${g.usd.toLocaleString("es-AR")}`)
    .join(" + ");
}

/**
 * Moneda con la que abre un presupuesto nuevo: dólares si el retiro es en más
 * de `noticeDays` días y se puede cotizar en dólares (hay dólar de precios y
 * precio sugerido en USD); si no, pesos. El empleado la puede cambiar.
 */
export function defaultQuoteCurrency(startKey: string, pricing: QuoteUsdPricing, hasUsdSuggestion: boolean): Currency {
  if (!pricing.todayKey || pricing.rate == null || !hasUsdSuggestion) return "ars";
  return daysBetweenKeys(pricing.todayKey, startKey) > pricing.noticeDays ? "usd" : "ars";
}

/** Pesos → dólares con el dólar de precios, redondeado a `decimals`. null sin dólar válido. */
export function arsToUsd(ars: number, rate: number | null, decimals = 0): number | null {
  if (rate == null || !(rate > 0) || !Number.isFinite(ars)) return null;
  const f = 10 ** decimals;
  return Math.round((ars / rate) * f) / f;
}

/** Un monto de la web (en pesos) en la moneda del presupuesto. Dólares enteros; 0 sin dólar. */
export function webAmountIn(ars: number, currency: Currency, rate: number | null): number {
  if (currency === "ars") return ars;
  return arsToUsd(ars, rate) ?? 0;
}

/**
 * Opcionales de la web con el precio en la moneda del presupuesto. En dólares,
 * con centavos: el importe de cada línea (`extraLineAmount`) ya se redondea a
 * dólares enteros, así un extra barato por día no se infla. Sin dólar, «sin
 * precio». El permiso de cruce a Chile vale un día de alquiler (ya en la
 * moneda del presupuesto), así que no se toca.
 */
export function extrasIn(extras: WebExtra[], currency: Currency, rate: number | null): WebExtra[] {
  if (currency === "ars") return extras;
  return extras.map((e) => ({ ...e, cost: e.cost == null ? null : arsToUsd(e.cost, rate, 2) }));
}

/** Ajustes por medio de pago en la moneda del presupuesto: los % no cambian; un monto fijo (en pesos) se pasa a dólares. */
export function adjustmentsIn(
  adjustments: PaymentPriceAdjustment[],
  currency: Currency,
  rate: number | null,
): PaymentPriceAdjustment[] {
  if (currency === "ars") return adjustments;
  return adjustments.flatMap((a) => {
    if (a.unit === "percent") return [a];
    const value = arsToUsd(a.value, rate, 2);
    return value == null ? [] : [{ ...a, value }];
  });
}

/**
 * «Pasar a reserva» de un presupuesto en dólares: la reserva y la Caja
 * trabajan en pesos (cobrar el saldo en dólares es el paso 4, sin hacer), así
 * que el alta llega en pesos con el dólar de precios de ese día. El alquiler,
 * redondeado a $1.000 como los precios de la web; el traslado y un descuento
 * en monto, al peso.
 */
export function usdQuoteToArs(
  usd: { listRent: number | null; deliveryFee: number | null; discountAmount: number | null },
  rate: number,
): { listRent: number | null; deliveryFee: number | null; discountAmount: number | null } {
  const conv = (n: number | null) => (n == null ? null : Math.round(n * rate));
  return {
    listRent: usd.listRent == null ? null : roundArs(usd.listRent * rate),
    deliveryFee: conv(usd.deliveryFee),
    discountAmount: conv(usd.discountAmount),
  };
}

/** Nota del equipo que deja el alta con lo acordado en dólares. */
export function usdQuoteTeamNote(totalUsd: number | null, rate: number | null, todayLabel: string): string {
  const total = totalUsd != null ? `total US$ ${totalUsd.toLocaleString("es-AR")}` : "sin total";
  const fx =
    rate != null
      ? `Pasado a pesos con el dólar de precios del ${todayLabel} ($ ${rate.toLocaleString("es-AR")}).`
      : "Sin dólar de precios: el precio se carga a mano.";
  return `Presupuesto acordado en dólares: ${total} (precio de lista, antes del medio de pago). ${fx}`;
}
