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
  const invalid = dayKeyError(key, todayKey);
  if (invalid) return { ok: false, error: invalid };
  const time = formatDateTimeInput(now).slice(11); // "HH:mm" de Mendoza
  return { ok: true, createdAt: mendozaWallTimeToUtc(`${key}T${time}`), backdated: true };
}

/** Por qué un día ("YYYY-MM-DD") no sirve como fecha de un movimiento, o null si sirve. */
function dayKeyError(key: string, todayKey: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(Date.parse(`${key}T00:00:00Z`))) {
    return "La fecha no es válida.";
  }
  if (key > todayKey) return "La fecha no puede ser posterior a hoy.";
  const daysBack = (Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${key}T00:00:00Z`)) / 86_400_000;
  if (daysBack > MOVEMENT_DATE_MAX_DAYS_BACK) return "La fecha es de hace más de un año. Revisala.";
  return null;
}

export type MovementRedateResult = { ok: true; createdAt: Date; changed: boolean } | { ok: false; error: string };

/**
 * Cambio de fecha de un movimiento ya cargado (`update_cash_movement`, v190):
 * mismas reglas que al cargarlo (nunca futura, hasta
 * `MOVEMENT_DATE_MAX_DAYS_BACK` días atrás). Conserva la hora del movimiento
 * (en hora de Mendoza), salvo que en el día nuevo esa hora todavía no llegó:
 * entonces queda ahora. Mismo día que ya tenía = sin cambios.
 */
export function resolveMovementRedate(dateKey: string, current: Date, now: Date = new Date()): MovementRedateResult {
  const key = dateKey.trim();
  const invalid = dayKeyError(key, formatDateInput(now));
  if (invalid) return { ok: false, error: invalid };
  if (key === formatDateInput(current)) return { ok: true, createdAt: current, changed: false };
  const time = formatDateTimeInput(current).slice(11);
  const moved = mendozaWallTimeToUtc(`${key}T${time}`);
  return { ok: true, createdAt: moved.getTime() > now.getTime() ? now : moved, changed: true };
}
