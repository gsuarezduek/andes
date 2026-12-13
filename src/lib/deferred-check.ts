import type { Prisma } from "@prisma/client";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { emptyCurrencyTotals, type Currency, type CurrencyTotals } from "@/lib/currency";

/**
 * Cheques diferidos en Caja (v205). Un egreso pagado con cheque tiene dos
 * fechas: la de emisión (`createdAt`, la del gasto: Movimientos y Reportes)
 * y la de cobro (`debitDate`, cuando el banco lo debita: el saldo de la
 * cuenta). Hasta la fecha de cobro queda «Pendiente de débito»: no resta del
 * saldo real ni del esperado de un arqueo, pero sí del saldo proyectado.
 * Al llegar el día pasa solo a «Debitado»; no hace falta ningún proceso.
 *
 * Puro (sin directiva ni `server-only`): lo usan el formulario, las acciones,
 * las consultas de saldo y la API.
 */

export type CheckStatus = "pending" | "debited" | "voided";

export const CHECK_STATUS_LABELS: Record<CheckStatus, string> = {
  pending: "Pendiente de débito",
  debited: "Debitado",
  voided: "Anulado",
};

/** Hasta cuántos días después de la emisión se acepta una fecha de cobro (frena un año mal tipeado). */
export const CHECK_DEBIT_MAX_DAYS_AHEAD = 731;

const DAY_MS = 86_400_000;

function keyToUtcMidnight(key: string): number {
  return Date.parse(`${key}T00:00:00Z`);
}

function isValidKey(key: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(keyToUtcMidnight(key)) && utcKey(keyToUtcMidnight(key)) === key;
}

function utcKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(key: string, days: number): string {
  return utcKey(keyToUtcMidnight(key) + days * DAY_MS);
}

/**
 * El instante que se guarda para un día de cobro: el comienzo de ese día en
 * Mendoza. Así un cheque que se cobra hoy ya cuenta como debitado todo el día.
 */
export function debitDateFromKey(key: string): Date {
  return mendozaWallTimeToUtc(`${key}T00:00`);
}

export type DebitDateResult = { ok: true; debitDate: Date } | { ok: false; error: string };

/**
 * Fecha de cobro de un cheque ("YYYY-MM-DD", día de Mendoza): obligatoria,
 * puede ser futura, nunca anterior a la emisión ni de más de
 * `CHECK_DEBIT_MAX_DAYS_AHEAD` días después. `realDebit`: «Marcar como
 * debitado» pide además que el día ya haya llegado.
 */
export function resolveDebitDate(
  key: string | null | undefined,
  issueDate: Date,
  opts: { realDebit?: boolean; now?: Date } = {},
): DebitDateResult {
  const k = (key ?? "").trim();
  if (!k) return { ok: false, error: "Falta la fecha de cobro del cheque." };
  if (!isValidKey(k)) return { ok: false, error: "La fecha de cobro no es válida." };
  const issueKey = formatDateInput(issueDate);
  if (k < issueKey) return { ok: false, error: "La fecha de cobro no puede ser anterior a la de emisión." };
  if (k > addDays(issueKey, CHECK_DEBIT_MAX_DAYS_AHEAD)) {
    return { ok: false, error: "La fecha de cobro es de más de dos años después de la emisión. Revisala." };
  }
  if (opts.realDebit && k > formatDateInput(opts.now ?? new Date())) {
    return { ok: false, error: "Para marcarlo como debitado, la fecha tiene que ser hoy o un día anterior." };
  }
  return { ok: true, debitDate: debitDateFromKey(k) };
}

/** Estado de un cheque: anulado, debitado (ya llegó el día de cobro) o pendiente. */
export function checkStatus(m: { debitDate: Date | null; checkVoidedAt: Date | null }, now: Date = new Date()): CheckStatus {
  if (m.checkVoidedAt) return "voided";
  return m.debitDate && m.debitDate.getTime() > now.getTime() ? "pending" : "debited";
}

/** La fecha en que un movimiento mueve el saldo de su cuenta: la de cobro si tiene, si no la del movimiento. */
export function balanceDate(m: { createdAt: Date; debitDate: Date | null }): Date {
  return m.debitDate ?? m.createdAt;
}

/** Si el movimiento ya cuenta para el saldo (`now` alcanzó su fecha de cobro). */
export function isDebited(m: { debitDate: Date | null }, now: Date = new Date()): boolean {
  return m.debitDate == null || m.debitDate.getTime() <= now.getTime();
}

/**
 * Lo que ya cuenta para el saldo real a `now`: todo movimiento sin fecha de
 * cobro (los de siempre, sin cambios) y los cheques (y sus comisiones) cuya
 * fecha de cobro ya llegó. Se combina con `AND` para no pisar otros `OR`.
 */
export function debitedWhere(now: Date): Prisma.CashMovementWhereInput {
  return { OR: [{ debitDate: null }, { debitDate: { lte: now } }] };
}

/** Pendiente de débito a `now`: la fecha de cobro todavía no llegó. */
export function pendingDebitWhere(now: Date): Prisma.CashMovementWhereInput {
  return { debitDate: { gt: now } };
}

/** Lunes ("YYYY-MM-DD") de la semana de un día, para agrupar los cheques por semana de cobro. */
export function weekStartKey(dayKey: string): string {
  const dow = new Date(keyToUtcMidnight(dayKey)).getUTCDay(); // 0 = domingo
  return addDays(dayKey, -((dow + 6) % 7));
}

export type CheckWeek<T> = { start: string; end: string; items: T[]; total: CurrencyTotals };

/**
 * Agrupa cheques por semana de cobro (lunes a domingo, hora de Mendoza), en
 * el orden en que llegan (ya ordenados por fecha de cobro), con el total de
 * cada semana por moneda (pesos y dólares nunca se suman). `amount` es lo que
 * suma cada uno a la semana (el cheque más su comisión, si se quiere).
 */
export function groupChecksByWeek<T extends { debitDate: Date; currency: Currency }>(
  items: T[],
  amountOf: (item: T) => number,
): CheckWeek<T>[] {
  const weeks: CheckWeek<T>[] = [];
  const byStart = new Map<string, CheckWeek<T>>();
  for (const item of items) {
    const start = weekStartKey(formatDateInput(item.debitDate));
    let week = byStart.get(start);
    if (!week) {
      week = { start, end: addDays(start, 6), items: [], total: emptyCurrencyTotals() };
      byStart.set(start, week);
      weeks.push(week);
    }
    week.items.push(item);
    week.total[item.currency] = Math.round((week.total[item.currency] + amountOf(item)) * 100) / 100;
  }
  return weeks;
}

/** Una cuota de «Varios cheques»: número opcional, monto y fecha de cobro propios. */
export type CheckInstallmentInput = { number?: string; amount: number; debitDateKey: string };

export const CHECK_INSTALLMENTS_MAX = 36;

/**
 * Valida todas las cuotas antes de cargar ninguna (se cargan juntas o
 * ninguna). Devuelve la fecha de cobro resuelta de cada una.
 */
export function validateCheckInstallments(
  rows: CheckInstallmentInput[],
  issueDate: Date,
): { ok: true; debitDates: Date[] } | { ok: false; error: string } {
  if (rows.length < 2) return { ok: false, error: "Cargá al menos dos cheques (para uno solo, usá «Un cheque»)." };
  if (rows.length > CHECK_INSTALLMENTS_MAX) return { ok: false, error: `Hasta ${CHECK_INSTALLMENTS_MAX} cheques por carga.` };
  const debitDates: Date[] = [];
  for (const [i, row] of rows.entries()) {
    if (!(row.amount > 0) || !Number.isFinite(row.amount)) {
      return { ok: false, error: `Cheque ${i + 1}: falta el monto.` };
    }
    const date = resolveDebitDate(row.debitDateKey, issueDate);
    if (!date.ok) return { ok: false, error: `Cheque ${i + 1}: ${date.error}` };
    debitDates.push(date.debitDate);
  }
  return { ok: true, debitDates };
}

/** Detalle de cada cuota: "Seguro Triunfo (cuota 3/7)". */
export function installmentDescription(description: string, index: number, count: number): string {
  return `${description} (cuota ${index + 1}/${count})`;
}

/**
 * Fechas mensuales para «Varios cheques» a partir de la primera: mismo día de
 * cada mes, o el último del mes si no existe (31/01 → 28/02 → 31/03).
 */
export function monthlyDebitKeys(firstKey: string, count: number): string[] {
  if (!isValidKey(firstKey) || count < 1) return [];
  const [y, m, d] = firstKey.split("-").map(Number);
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const monthIndex = m - 1 + i;
    const year = y + Math.floor(monthIndex / 12);
    const month = monthIndex % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    keys.push(utcKey(Date.UTC(year, month, Math.min(d, lastDay))));
  }
  return keys;
}

/** "15/12 al 21/12": encabezado de cada semana de cobro. */
export function weekLabel(week: { start: string; end: string }): string {
  const short = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  return `${short(week.start)} al ${short(week.end)}`;
}
