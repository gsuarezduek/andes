/**
 * La tabla de precios por días de la web armada con la regla de alquiler
 * largo (v221): precio de 1 día × días − el % del tramo. Puro: lo usan la
 * vista previa de Vehículos → Tarifas y el sync que la manda a la web.
 *
 * Solo toca los días que la web ya tiene (la cantidad máxima de días la sigue
 * decidiendo VikRentCar) y nunca el de 1 día, que es el que se carga a mano.
 */
import { longRentalTierFor, type LongRentalTier } from "@/lib/long-rental-discount";

export type WebRateChangePlan = { days: number; oldCost: number; newCost: number };
export type WebRateCarPlan = { wpCarId: number; base: number; changes: WebRateChangePlan[] };

/** Total de `days` días según la regla, desde el precio de 1 día. */
export function ruleCost(base: number, days: number, tiers: LongRentalTier[]): number {
  const tier = longRentalTierFor(days, tiers);
  return Math.round(base * days * (1 - (tier?.percent ?? 0) / 100));
}

/**
 * Qué filas de la web hay que cambiar para cada modelo. Sin precio de 1 día
 * no se toca el modelo. Diferencias de menos de $1 no cuentan (redondeo).
 */
export function planWebRateRule(
  models: { wpCarId: number; webRates: [number, number][] }[],
  tiers: LongRentalTier[],
): WebRateCarPlan[] {
  const plans: WebRateCarPlan[] = [];
  for (const m of models) {
    const base = m.webRates.find(([d]) => d === 1)?.[1];
    if (base == null || base <= 0) continue;
    const changes: WebRateChangePlan[] = [];
    for (const [days, cost] of m.webRates) {
      if (days <= 1) continue;
      const target = ruleCost(base, days, tiers);
      if (Math.abs(target - cost) >= 1) changes.push({ days, oldCost: cost, newCost: target });
    }
    if (changes.length > 0) plans.push({ wpCarId: m.wpCarId, base, changes });
  }
  return plans;
}

/**
 * Para restaurar: las filas de la foto que se sacó al prender la regla que hoy
 * tienen otro precio. Nunca el de 1 día (se carga a mano en la web y puede
 * haber cambiado a propósito).
 */
export function restoreTargets(
  snapshot: { wpCarId: number; days: number; cost: number }[],
  current: Map<string, number>,
): Map<number, { days: number; oldCost: number; newCost: number }[]> {
  const byCar = new Map<number, { days: number; oldCost: number; newCost: number }[]>();
  for (const s of snapshot) {
    if (s.days <= 1) continue;
    const now = current.get(`${s.wpCarId}:${s.days}`);
    if (now == null || Math.abs(now - s.cost) < 1) continue;
    const list = byCar.get(s.wpCarId) ?? [];
    list.push({ days: s.days, oldCost: now, newCost: s.cost });
    byCar.set(s.wpCarId, list);
  }
  for (const list of byCar.values()) list.sort((a, b) => a.days - b.days);
  return byCar;
}
