/**
 * Descuento por alquiler largo (v156): tramos editables en Configuración →
 * Condiciones, ej. "desde 7 días: 10 %", "desde 15 días: 15 %". Se aplica en
 * todo Andes donde se cotiza (presupuestador del Calendario, mensaje de
 * WhatsApp del presupuesto y bot) a través de `quotePriceOptions`.
 *
 * Reglas (decisiones del dueño, v156):
 * - Vale el tramo más alto que el alquiler alcanza ("desde N días" = N o más;
 *   v221, antes "más de N"). La misma regla arma la tabla de precios por días
 *   de la web (`src/lib/web-rate-rule.ts`).
 * - Con un descuento por medio de pago, ese % va después, sobre el precio ya
 *   rebajado, como en la web (10 % y 5 % = 14,5 %; v222, antes se sumaban).
 * - Solo sobre el alquiler del auto, no sobre el traslado.
 *
 * Pura y sin `server-only`: la usan el presupuestador (Client Component), el
 * servidor y el bot.
 */

/** `fromDays`: desde cuántos días cobrados vale el tramo (inclusive). */
export type LongRentalTier = { fromDays: number; percent: number };

/** Mismo valor que el default de la columna `condition_settings.long_rental_tiers` (si el singleton todavía no existe). */
export const DEFAULT_LONG_RENTAL_TIERS: LongRentalTier[] = [
  { fromDays: 7, percent: 10 },
  { fromDays: 15, percent: 15 },
  { fromDays: 30, percent: 20 },
];

/**
 * Lo guardado en `ConditionSettings.longRentalTiers` → tramos válidos, de
 * menor a mayor. Acepta el formato anterior a v221 (`overDays`, "más de N")
 * como `fromDays = N + 1`, que es lo mismo.
 */
export function parseLongRentalTiers(raw: unknown): LongRentalTier[] {
  if (!Array.isArray(raw)) return [];
  const byDays = new Map<number, number>();
  for (const t of raw) {
    if (!t || typeof t !== "object") continue;
    const r = t as Record<string, unknown>;
    const fromDays = r.fromDays != null ? Number(r.fromDays) : r.overDays != null ? Number(r.overDays) + 1 : NaN;
    const percent = Number(r.percent);
    if (!Number.isInteger(fromDays) || fromDays < 2 || fromDays > 366) continue;
    if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) continue;
    byDays.set(fromDays, Math.round(percent * 100) / 100);
  }
  return [...byDays.entries()].map(([fromDays, percent]) => ({ fromDays, percent })).sort((a, b) => a.fromDays - b.fromDays);
}

/** El tramo que aplica a un alquiler de `days` días cobrados, o null. */
export function longRentalTierFor(days: number, tiers: LongRentalTier[]): LongRentalTier | null {
  let best: LongRentalTier | null = null;
  for (const t of tiers) {
    if (days >= t.fromDays && (!best || t.fromDays > best.fromDays)) best = t;
  }
  return best;
}

/** "10 % desde 7 días, 15 % desde 15 días" (null sin tramos). */
export function formatLongRentalTiers(tiers: LongRentalTier[]): string | null {
  if (tiers.length === 0) return null;
  return tiers.map((t) => `${t.percent.toLocaleString("es-AR")} % desde ${t.fromDays} días`).join(", ");
}

/** "Descuento por alquiler largo (desde 7 días): −10 %". */
export function longRentalLabel(tier: LongRentalTier): string {
  return `Descuento por alquiler largo (desde ${tier.fromDays} días): −${tier.percent.toLocaleString("es-AR")} %`;
}
