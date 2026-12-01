import type { Currency } from "@prisma/client";

/**
 * Precios de la competencia cargados a mano (v127): un auto por competidor
 * (`CompetitorCar`) con historial de precios por día (`CompetitorCarPrice`).
 * Lógica pura, sin Prisma — testeada en `__tests__/manual.test.ts`.
 */

/** `adapterKey` de un competidor sin búsqueda automática: el motor de scraping lo saltea. */
export const MANUAL_ADAPTER_KEY = "manual";

export type ManualPrice = {
  dailyPrice: number;
  currency: Currency;
  quotedAt: Date;
  createdByName: string;
  note: string | null;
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
