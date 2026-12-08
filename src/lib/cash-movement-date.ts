import { formatDateInput, formatDateTimeInput, mendozaWallTimeToUtc } from "@/lib/datetime";

/**
 * Fecha de un movimiento de Caja cargado a mano (v163). `CashMovement.createdAt`
 * es la fecha del movimiento en todo Caja y Reportes, así que un ingreso o un
 * egreso que se carga otro día se guarda con la fecha en que ocurrió.
 *
 * Puro (sin directiva): lo usan el formulario y la Server Action.
 */

/** Hasta cuántos días para atrás se puede fechar un movimiento (frena un año mal tipeado). */
export const MOVEMENT_DATE_MAX_DAYS_BACK = 366;

export type MovementDateResult =
  | { ok: true; createdAt: Date; backdated: boolean }
  | { ok: false; error: string };

/**
 * `dateKey` es "YYYY-MM-DD" (día en hora de Mendoza) o vacío. Vacío u hoy →
 * ahora mismo. Un día anterior → ese día a la misma hora de ahora (así los
 * movimientos de un mismo día no quedan todos a la misma hora). No se acepta
 * una fecha futura ni una de hace más de `MOVEMENT_DATE_MAX_DAYS_BACK` días.
 */
export function resolveMovementDate(dateKey: string | null | undefined, now: Date = new Date()): MovementDateResult {
  const key = (dateKey ?? "").trim();
  const todayKey = formatDateInput(now);
  if (!key || key === todayKey) return { ok: true, createdAt: now, backdated: false };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(Date.parse(`${key}T00:00:00Z`))) {
    return { ok: false, error: "La fecha no es válida." };
  }
  if (key > todayKey) return { ok: false, error: "La fecha no puede ser posterior a hoy." };
  const daysBack = (Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${key}T00:00:00Z`)) / 86_400_000;
  if (daysBack > MOVEMENT_DATE_MAX_DAYS_BACK) {
    return { ok: false, error: "La fecha es de hace más de un año. Revisala." };
  }
  const time = formatDateTimeInput(now).slice(11); // "HH:mm" de Mendoza
  return { ok: true, createdAt: mendozaWallTimeToUtc(`${key}T${time}`), backdated: true };
}
