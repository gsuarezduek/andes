/**
 * Descuento por alquiler largo (v156): tramos editables en Configuración →
 * Condiciones, ej. "más de 7 días: 10 %", "más de 15 días: 15 %". Se aplica en
 * todo Andes donde se cotiza (presupuestador del Calendario, mensaje de
 * WhatsApp del presupuesto y bot) a través de `quotePriceOptions`.
 *
 * Reglas (decisiones del dueño, v156):
 * - Vale el tramo más alto que el alquiler supera ("más de N días" = N+1 o más).
 * - Con un descuento por medio de pago, los porcentajes se suman (10 % + 5 % =
 *   15 % sobre el precio de lista).
 * - Solo sobre el alquiler del auto, no sobre el traslado.
 *
 * Pura y sin `server-only`: la usan el presupuestador (Client Component), el
 * servidor y el bot.
 */

export type LongRentalTier = { overDays: number; percent: number };

/** Mismo valor que el default de la columna `condition_settings.long_rental_tiers` (si el singleton todavía no existe). */
export const DEFAULT_LONG_RENTAL_TIERS: LongRentalTier[] = [
  { overDays: 7, percent: 10 },
  { overDays: 15, percent: 15 },
];

/** Lo guardado en `ConditionSettings.longRentalTiers` → tramos válidos, de menor a mayor. */
export function parseLongRentalTiers(raw: unknown): LongRentalTier[] {
  if (!Array.isArray(raw)) return [];
  const byDays = new Map<number, number>();
  for (const t of raw) {
    if (!t || typeof t !== "object") continue;
    const overDays = Number((t as Record<string, unknown>).overDays);
    const percent = Number((t as Record<string, unknown>).percent);
    if (!Number.isInteger(overDays) || overDays < 1 || overDays > 365) continue;
    if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) continue;
    byDays.set(overDays, Math.round(percent * 100) / 100);
  }
  return [...byDays.entries()].map(([overDays, percent]) => ({ overDays, percent })).sort((a, b) => a.overDays - b.overDays);
}

/** El tramo que aplica a un alquiler de `days` días cobrados, o null. */
export function longRentalTierFor(days: number, tiers: LongRentalTier[]): LongRentalTier | null {
  let best: LongRentalTier | null = null;
  for (const t of tiers) {
    if (days > t.overDays && (!best || t.overDays > best.overDays)) best = t;
  }
  return best;
}

/** "10 % más de 7 días, 15 % más de 15 días" (null sin tramos). */
export function formatLongRentalTiers(tiers: LongRentalTier[]): string | null {
  if (tiers.length === 0) return null;
  return tiers.map((t) => `${t.percent.toLocaleString("es-AR")} % más de ${t.overDays} días`).join(", ");
}

/** "Descuento por alquiler largo (más de 7 días): −10 %". */
export function longRentalLabel(tier: LongRentalTier): string {
  return `Descuento por alquiler largo (más de ${tier.overDays} días): −${tier.percent.toLocaleString("es-AR")} %`;
}
