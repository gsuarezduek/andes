import { formatDate, formatDateInput } from "@/lib/datetime";
import { sumByCurrency, type Currency, type CurrencyTotals } from "@/lib/currency";

/**
 * Filtro de fechas de Caja → Facturación (puro, sin Prisma, testeado). Un
 * ingreso pertenece al día en que entró (`createdAt`, hora Mendoza) — tanto
 * si sigue pendiente como si ya se facturó —, así las tarjetas y la lista de
 * un período hablan siempre del mismo conjunto de ingresos.
 */
export type InvoicingPeriod =
  /** Todo el historial (la vista de siempre). */
  | { kind: "all" }
  /** "YYYY-MM". */
  | { kind: "month"; month: string }
  /** "YYYY-MM-DD", ambos inclusive. Un extremo vacío ("") no limita de ese lado. */
  | { kind: "range"; from: string; to: string };

/** Día ("YYYY-MM-DD", hora Mendoza) en que entró un ingreso. */
export function incomeDayKey(m: { createdAt: Date }): string {
  return formatDateInput(m.createdAt);
}

/** `Invoice.date` es `@db.Date` (fecha pura, guardada a medianoche UTC): no pasa por la zona horaria. */
export function invoiceLogDayKey(inv: { date: Date }): string {
  return inv.date.toISOString().slice(0, 10);
}

/** ¿El día cae en el período? Un rango con las fechas invertidas se lee al derecho. */
export function isInInvoicingPeriod(dayKey: string, period: InvoicingPeriod): boolean {
  if (period.kind === "all") return true;
  if (period.kind === "month") return dayKey.slice(0, 7) === period.month;
  const inverted = !!period.from && !!period.to && period.from > period.to;
  const from = inverted ? period.to : period.from;
  const to = inverted ? period.from : period.to;
  return (!from || dayKey >= from) && (!to || dayKey <= to);
}

/**
 * Rango con el que arranca "Personalizado": el mes que se estaba mirando
 * completo o, viniendo de "Total", del 1° del mes actual a hoy.
 */
export function initialInvoicingRange(period: InvoicingPeriod, now: Date): { kind: "range"; from: string; to: string } {
  if (period.kind === "range") return period;
  if (period.kind === "month") {
    const [y, m] = period.month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { kind: "range", from: `${period.month}-01`, to: `${period.month}-${lastDay}` };
  }
  const today = formatDateInput(now);
  return { kind: "range", from: `${today.slice(0, 7)}-01`, to: today };
}

const MONTH_FORMATTER = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" });

/** "2026-11" → "Noviembre 2026". */
export function invoicingMonthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const name = MONTH_FORMATTER.format(new Date(Date.UTC(y, m - 1, 15)));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

/** Leyenda del período elegido ("Diciembre de 2026", "Del 1/12 al 10/12", "Desde siempre"). */
export function invoicingPeriodCaption(p: InvoicingPeriod): string {
  if (p.kind === "all") return "Desde siempre";
  if (p.kind === "month") return invoicingMonthLabel(p.month);
  const day = (k: string) => formatDate(new Date(`${k}T12:00:00Z`));
  if (p.from && p.to) return `Del ${day(p.from < p.to ? p.from : p.to)} al ${day(p.from < p.to ? p.to : p.from)}`;
  if (p.from) return `Desde el ${day(p.from)}`;
  if (p.to) return `Hasta el ${day(p.to)}`;
  return "Desde siempre";
}

/**
 * Meses para el selector, a partir de los días ("YYYY-MM-DD") con algún
 * ingreso o factura cargada, más el mes actual (aunque esté vacío), del más
 * nuevo al más viejo.
 */
export function invoicingMonthOptions(dayKeys: string[], now: Date): { key: string; label: string }[] {
  const all = new Set([...dayKeys, formatDateInput(now)].map((k) => k.slice(0, 7)));
  return [...all]
    .sort((a, b) => (a < b ? 1 : -1))
    .map((key) => ({ key, label: invoicingMonthLabel(key) }));
}

export type InvoicingSummary = {
  pendingTotal: CurrencyTotals;
  invoicedTotal: CurrencyTotals;
  pendingCount: number;
  invoicedCount: number;
  /** % de ingresos ya facturados (por cantidad, no por monto: no se mezclan pesos y dólares). Null si no hay ninguno. */
  progressPercent: number | null;
};

export function summarizeInvoicing(
  rows: { amount: number; currency: Currency; invoicedAt: Date | null }[],
): InvoicingSummary {
  const pending = rows.filter((m) => !m.invoicedAt);
  const invoiced = rows.filter((m) => !!m.invoicedAt);
  return {
    pendingTotal: sumByCurrency(pending),
    invoicedTotal: sumByCurrency(invoiced),
    pendingCount: pending.length,
    invoicedCount: invoiced.length,
    progressPercent: rows.length === 0 ? null : Math.round((invoiced.length / rows.length) * 100),
  };
}
