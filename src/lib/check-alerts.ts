import { formatMoney } from "@/lib/contract";
import { CURRENCIES, emptyCurrencyTotals, type Currency, type CurrencyTotals } from "@/lib/currency";
import { formatSpecialDateLabel } from "@/lib/special-dates";

/**
 * Aviso automático de cheques que se debitan (v211). Lógica pura: qué avisos
 * tocan un día, y el título y el detalle de cada uno. La lectura de los
 * cheques, la creación de las tareas y su reconciliación están en
 * `check-alerts-server.ts`.
 *
 * Tres avisos por fecha de cobro (todos como tarea de /tasks):
 * - `day`: el mismo día, prioridad alta («Hoy se debitan cheques…»). Sale
 *   aunque la fecha caiga en fin de semana o feriado.
 * - `prev`: si la fecha cae en fin de semana o día especial (feriado cargado
 *   en Horarios), el día hábil anterior, prioridad alta.
 * - `soon`: dos días antes, prioridad normal. Se omite si coincide con el
 *   `prev` (que ya avisa ese día con prioridad alta).
 *
 * Pesos y dólares nunca se suman: el total se muestra por moneda.
 */

export type CheckAlertKind = "day" | "prev" | "soon";

/**
 * Qué cheques ve cada copia: `all` (no hay cheques de cuentas «Solo
 * Finanzas» ese día: una sola versión para todos), `std` (sin esos cheques,
 * para los admins) o `fin` (con todos, para Finanzas, Socios y el propietario).
 */
export type CheckAlertScope = "all" | "std" | "fin";

export const CHECK_ALERT_HOUR = "07:00";
export const CHECK_ALERT_SOON_DAYS = 2;
export const CHECK_ALERT_LINK = "/caja/cheques";
export const CHECK_ALERT_AUTHOR = "Andes (automático)";

export type AlertCheck = {
  checkNumber: string | null;
  amount: number;
  /** Comisión del medio de pago que se debita con el cheque (null si no tiene). */
  commission: number | null;
  currency: Currency;
  accountName: string;
  recipientName: string | null;
  categoryName: string | null;
  description: string;
  /** Ya se confirmó con «Marcar como debitado». */
  confirmed: boolean;
};

const DAY_MS = 86_400_000;

export function addDaysToKey(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Día hábil: de lunes a viernes y no cargado como día especial. */
export function isBusinessDay(key: string, specialKeys: ReadonlySet<string>): boolean {
  const dow = new Date(`${key}T12:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !specialKeys.has(key);
}

export function previousBusinessDay(key: string, specialKeys: ReadonlySet<string>): string {
  let k = addDaysToKey(key, -1);
  while (!isBusinessDay(k, specialKeys)) k = addDaysToKey(k, -1);
  return k;
}

/** Clave de idempotencia de un aviso: una por tipo y fecha de cobro, sin importar cuántas copias tenga. */
export function alertRunKey(kind: CheckAlertKind, dateKey: string): string {
  return `checks:${kind}:${dateKey}`;
}

/** Clave que agrupa las copias de un aviso que ven lo mismo (`Task.alertKey`). */
export function taskAlertKey(kind: CheckAlertKind, dateKey: string, scope: CheckAlertScope): string {
  return `${alertRunKey(kind, dateKey)}:${scope}`;
}

export function parseTaskAlertKey(
  key: string,
): { kind: CheckAlertKind; dateKey: string; scope: CheckAlertScope } | null {
  const m = /^checks:(day|prev|soon):(\d{4}-\d{2}-\d{2}):(all|std|fin)$/.exec(key);
  return m ? { kind: m[1] as CheckAlertKind, dateKey: m[2], scope: m[3] as CheckAlertScope } : null;
}

/** Hasta cuántos días adelante se busca una fecha inhábil cuyo día hábil anterior sea hoy. */
const MAX_NON_BUSINESS_STRETCH = 10;

/**
 * Los avisos que tocan el día `todayKey`: el de hoy, el preventivo de dentro
 * de dos días y el del día hábil anterior de cada fecha inhábil que viene.
 */
export function alertsDueOn(
  todayKey: string,
  specialKeys: ReadonlySet<string>,
): { kind: CheckAlertKind; dateKey: string }[] {
  const due: { kind: CheckAlertKind; dateKey: string }[] = [{ kind: "day", dateKey: todayKey }];
  if (isBusinessDay(todayKey, specialKeys)) {
    for (let i = 1; i <= MAX_NON_BUSINESS_STRETCH; i++) {
      const d = addDaysToKey(todayKey, i);
      if (isBusinessDay(d, specialKeys)) break;
      due.push({ kind: "prev", dateKey: d });
    }
  }
  const soon = addDaysToKey(todayKey, CHECK_ALERT_SOON_DAYS);
  const coveredByPrev = !isBusinessDay(soon, specialKeys) && previousBusinessDay(soon, specialKeys) === todayKey;
  if (!coveredByPrev) due.push({ kind: "soon", dateKey: soon });
  return due;
}

/** Lo que se debita por cada cheque: el monto más su comisión. */
function debitAmount(c: AlertCheck): number {
  return c.amount + (c.commission ?? 0);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function totalsOf(checks: AlertCheck[]): CurrencyTotals {
  const t = emptyCurrencyTotals();
  for (const c of checks) t[c.currency] = round2(t[c.currency] + debitAmount(c));
  return t;
}

/** "$ 500.000" o "$ 500.000 + US$ 1.200": pesos y dólares nunca se suman. */
export function formatTotals(t: CurrencyTotals): string {
  // Espacio no separable después del símbolo: en el celular el título no corta "$" de su monto.
  const parts = CURRENCIES.filter((c) => t[c] !== 0).map((c) => formatMoney(t[c], c).replace(/\$\s/, "$\u00a0"));
  return parts.length ? parts.join(" + ") : formatMoney(0, "ars");
}

function countLabel(n: number): string {
  return n === 1 ? "1 cheque" : `${n} cheques`;
}

/** "Viernes 8 de enero de 2027". */
export function longDateLabel(key: string): string {
  return `${formatSpecialDateLabel(key)} de ${key.slice(0, 4)}`;
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function checkLine(c: AlertCheck): string {
  const parts = [
    c.checkNumber ? `N° ${c.checkNumber}` : "Sin número",
    c.commission ? `${formatMoney(c.amount, c.currency)} + comisión ${formatMoney(c.commission, c.currency)}` : formatMoney(c.amount, c.currency),
    `Cuenta: ${c.accountName}`,
    `Para: ${c.recipientName ?? "—"}`,
    `Categoría: ${c.categoryName ?? "—"}`,
    c.description || "Sin descripción",
  ];
  return `• ${parts.join(" · ")}${c.confirmed ? " (ya confirmado como debitado)" : ""}`;
}

/** Título y detalle de un aviso; `null` si esa fecha no tiene cheques. */
export function buildCheckAlert(
  kind: CheckAlertKind,
  dateKey: string,
  checks: AlertCheck[],
): { title: string; details: string } | null {
  if (checks.length === 0) return null;
  const total = formatTotals(totalsOf(checks));
  const count = countLabel(checks.length);
  const title =
    kind === "day"
      ? `Hoy se debitan cheques: ${total} (${count})`
      : kind === "prev"
        ? `El ${lowerFirst(formatSpecialDateLabel(dateKey))} se debitan cheques: ${total} (${count})`
        : `En ${CHECK_ALERT_SOON_DAYS} días se debitan ${total} en cheques (${count})`;

  const byAccount = new Map<string, AlertCheck[]>();
  for (const c of checks) byAccount.set(c.accountName, [...(byAccount.get(c.accountName) ?? []), c]);
  const accountLines = [...byAccount.entries()].map(([name, list]) => `• ${name}: ${formatTotals(totalsOf(list))}`);

  const lines = [
    `Fecha de cobro: ${longDateLabel(dateKey)}`,
    "",
    ...checks.map(checkLine),
    "",
    "Total por cuenta (con comisiones):",
    ...accountLines,
    "",
    kind === "prev"
      ? "Cae en fin de semana o feriado: tené ese saldo en la cuenta desde hoy, antes de que el banco debite."
      : "Tené ese saldo en la cuenta antes de que el banco debite.",
  ];
  return { title, details: lines.join("\n") };
}
