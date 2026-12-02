import type { Currency } from "@prisma/client";

/**
 * Precios de la competencia cargados a mano (v127): un auto por competidor
 * (`CompetitorCar`) con historial de precios por día (`CompetitorCarPrice`).
 * Lógica pura, sin Prisma — testeada en `__tests__/manual.test.ts`.
 */

/** `adapterKey` de un competidor sin búsqueda automática: el motor de scraping lo saltea. */
export const MANUAL_ADAPTER_KEY = "manual";

/**
 * Interruptor de la búsqueda automática de precios (scraping de los sitios,
 * v32/v130). Apagado a pedido del dueño (v132): solo se cargan precios a
 * mano. Con `false` no hay botón "Actualizar precios ahora", el cron no
 * corre, la tabla ignora los precios automáticos y no se ofrecen adaptadores
 * ni la cola de rótulos. Nada se borra: adaptadores, motor y los precios
 * automáticos ya guardados (historial) siguen ahí. Para reactivarlo, `true`.
 */
export const AUTOMATIC_PRICES_ENABLED = false;

export type ManualPrice = {
  dailyPrice: number;
  currency: Currency;
  quotedAt: Date;
  createdByName: string;
  note: string | null;
  /** "YYYY-MM-DD" del alquiler cotizado; null en precios cargados sin fechas. */
  pickupDate?: string | null;
  returnDate?: string | null;
  totalPrice?: number | null;
  days?: number | null;
  quoteUrl?: string | null;
  /** v135. */
  id?: string;
  availability?: "available" | "limited";
  quotedModel?: string | null;
  location?: string | null;
};

export type ManualCar = {
  label: string;
  categoryId: string | null;
  /** Precio vigente (el más reciente), o null si el auto todavía no tiene ninguno. */
  current: ManualPrice | null;
};

/** El precio más reciente de una lista (por `quotedAt`), o null si está vacía. */
export function latestManualPrice<T extends { quotedAt: Date }>(prices: T[]): T | null {
  let latest: T | null = null;
  for (const p of prices) {
    if (!latest || p.quotedAt.getTime() > latest.quotedAt.getTime()) latest = p;
  }
  return latest;
}

/**
 * Por categoría, el auto más barato de un competidor — "cuánto pagaría por un
 * SUV ahí", mismo criterio que `pickCheapestPerCategory` del scraping. Nunca
 * compara pesos contra dólares: si la categoría tiene algún precio en ARS, se
 * elige entre esos; solo si todos están en USD se elige el USD más barato.
 * Autos sin categoría o sin precio no cuentan.
 */
export function cheapestManualPerCategory(cars: ManualCar[]): Map<string, ManualCar & { current: ManualPrice }> {
  const best = new Map<string, ManualCar & { current: ManualPrice }>();
  for (const car of cars) {
    if (car.categoryId == null || car.current == null) continue;
    const candidate = car as ManualCar & { current: ManualPrice };
    const current = best.get(car.categoryId);
    if (!current || isBetter(candidate.current, current.current)) best.set(car.categoryId, candidate);
  }
  return best;
}

function isBetter(a: ManualPrice, b: ManualPrice): boolean {
  if (a.currency !== b.currency) return a.currency === "ars";
  return a.dailyPrice < b.dailyPrice;
}

// ---------------------------------------------------------------------------
// v132: cotizaciones con fechas de alquiler, total y días.
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function dayNumber(key: string): number {
  return Math.round(new Date(`${key}T00:00:00.000Z`).getTime() / DAY_MS);
}

/** "YYYY-MM-DD" + n días. */
export function addDaysToKey(key: string, days: number): string {
  return new Date((dayNumber(key) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** Días de alquiler entre retiro y devolución (mismo día = 1). null si la devolución es anterior al retiro. */
export function rentalDays(pickupKey: string, returnKey: string): number | null {
  const diff = dayNumber(returnKey) - dayNumber(pickupKey);
  if (diff < 0) return null;
  return Math.max(1, diff);
}

/** Precio por día comparable: total / días, redondeado a 2 decimales. */
export function dailyFromTotal(total: number, days: number): number {
  return Math.round((total / days) * 100) / 100;
}

/**
 * Qué precio de un auto entra en una vista (Hoy, +30, +60…): el de retiro
 * más cercano a la fecha objetivo, dentro de ± `toleranceDays`; a igual
 * distancia, el cotizado más recientemente. Los precios viejos sin fechas
 * solo valen para Hoy (`offsetDays` 0), y solo si no hay uno con fechas que
 * entre en la tolerancia. Si no hay ninguno, null: nunca se reutiliza el
 * precio de otra ventana.
 */
export function pickPriceForTarget<T extends { pickupDate?: string | null; quotedAt: Date }>(
  prices: T[],
  opts: { targetKey: string; offsetDays: number; toleranceDays: number },
): T | null {
  const target = dayNumber(opts.targetKey);
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const p of prices) {
    if (!p.pickupDate) continue;
    const distance = Math.abs(dayNumber(p.pickupDate) - target);
    if (distance > opts.toleranceDays) continue;
    if (
      distance < bestDistance ||
      (distance === bestDistance && best && p.quotedAt.getTime() > best.quotedAt.getTime())
    ) {
      best = p;
      bestDistance = distance;
    }
  }
  if (best || opts.offsetDays !== 0) return best;
  return latestManualPrice(prices.filter((p) => !p.pickupDate));
}

/**
 * v135: ¿la celda de un competidor × categoría muestra "Sin disponibilidad"?
 * Sí si hay un registro de falta de stock para esta vista y es más reciente
 * que todos los precios de esa categoría que entran en la vista (la última
 * consulta manda: si la semana pasada había precio y hoy no hay autos, "Sin
 * disp."; si después se volvió a conseguir precio, el precio).
 */
export function stockoutWins(stockout: { quotedAt: Date } | null, prices: { quotedAt: Date }[]): boolean {
  if (!stockout) return false;
  return prices.every((p) => p.quotedAt.getTime() < stockout.quotedAt.getTime());
}

/** ¿El precio se cotizó hace más de `staleDays` días? */
export function isStalePrice(quotedAt: Date, now: Date, staleDays: number): boolean {
  return now.getTime() - quotedAt.getTime() > staleDays * DAY_MS;
}

/** URL http(s) válida o null (para el link de la cotización). */
export function normalizeQuoteUrl(raw: string): string | null | { error: string } {
  const v = raw.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return { error: "El link tiene que empezar con http:// o https://" };
    return u.toString();
  } catch {
    return { error: "El link no es una dirección válida." };
  }
}

/** "2026-12-08" → "08/12/2026" (o "08/12" con `short`), sin pasar por Date: una fecha pura no se corre de día. */
export function formatDateKey(key: string, short = false): string {
  const [y, m, d] = key.split("-");
  return short ? `${d}/${m}` : `${d}/${m}/${y}`;
}
