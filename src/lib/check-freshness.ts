/**
 * Qué tan reciente es el último arqueo o conciliación de una cuenta (v186),
 * para el color de la tarjeta: verde = hecho hace poco (la tarjeta se muestra
 * "como hecha", con los botones plegados), naranja = conviene hacerlo, rojo =
 * hace mucho o nunca. Se puede hacer en cualquier momento; esto solo cambia
 * qué tan visible está el pedido. Puro: lo usan el Home y la página de la
 * cuenta (cliente) y los tests.
 */

export type CheckFreshness = "fresh" | "due" | "overdue";

/** Horas hasta las que es verde (`freshHours`) y desde las que es rojo (`overdueHours`). */
export type FreshnessThresholds = { freshHours: number; overdueHours: number };

/** Arqueo de efectivo (Home y cuentas de efectivo): verde < 6 h, naranja 6–24 h, rojo ≥ 24 h. */
export const CASH_COUNT_FRESHNESS: FreshnessThresholds = { freshHours: 6, overdueHours: 24 };

/** Conciliación de un banco o billetera: verde < 3 días, naranja 3–7 días, rojo ≥ 7 días. */
export const RECONCILIATION_FRESHNESS: FreshnessThresholds = { freshHours: 72, overdueHours: 7 * 24 };

const HOUR = 60 * 60 * 1000;

export function checkFreshness(lastAt: Date | null, now: Date, t: FreshnessThresholds): CheckFreshness {
  if (!lastAt) return "overdue";
  const hours = (now.getTime() - lastAt.getTime()) / HOUR;
  if (hours < t.freshHours) return "fresh";
  if (hours < t.overdueHours) return "due";
  return "overdue";
}

/** "recién", "hace 25 min", "hace 3 h", "hace 2 días". */
export function checkAgeText(lastAt: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - lastAt.getTime()) / 60_000));
  if (minutes < 1) return "recién";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} días`;
}

/** Clases de la tarjeta según qué tan reciente es el control. */
export const FRESHNESS_CARD_CLASS: Record<CheckFreshness, string> = {
  fresh: "border-emerald-500/40 bg-emerald-500/5",
  due: "border-amber-500/50 bg-amber-500/5",
  overdue: "border-red-500/50 bg-red-500/5",
};

/** Clases del texto "hace …" según qué tan reciente es el control. */
export const FRESHNESS_TEXT_CLASS: Record<CheckFreshness, string> = {
  fresh: "text-emerald-700 dark:text-emerald-400",
  due: "font-medium text-amber-700 dark:text-amber-400",
  overdue: "font-medium text-red-700 dark:text-red-400",
};
