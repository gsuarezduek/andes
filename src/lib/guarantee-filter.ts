import { formatDateInput, formatDateTime } from "@/lib/datetime";
import { sumByCurrency, type Currency, type CurrencyTotals } from "@/lib/currency";
import { initialInvoicingRange, isInInvoicingPeriod, type InvoicingPeriod } from "@/lib/invoicing-period";

/**
 * Filtro por fecha de Caja → Garantías y su CSV (v164). Puro (sin Prisma ni
 * directiva): lo comparten la pantalla y `/api/caja/guarantees/export`, así el
 * archivo baja lo mismo que se ve.
 *
 * El período es el mismo de Facturación (`InvoicingPeriod`: todo, un mes o un
 * rango). `basis` dice qué fecha se mira: la de toma (`createdAt`) o la de
 * resolución (`guaranteeResolvedAt`; una garantía activa no tiene, así que
 * queda afuera de cualquier período que no sea "todo").
 */
export type GuaranteeDateBasis = "taken" | "resolved";

export type GuaranteeLike = {
  createdAt: Date;
  guaranteeResolvedAt: Date | null;
  amount: number;
  currency: Currency;
  guaranteeChargedAmount: number | null;
  guaranteeReturnedAmount: number | null;
};

export function guaranteeDayKey(g: GuaranteeLike, basis: GuaranteeDateBasis): string | null {
  if (basis === "taken") return formatDateInput(g.createdAt);
  return g.guaranteeResolvedAt ? formatDateInput(g.guaranteeResolvedAt) : null;
}

export function isGuaranteeInPeriod(g: GuaranteeLike, period: InvoicingPeriod, basis: GuaranteeDateBasis): boolean {
  if (period.kind === "all") return true;
  const key = guaranteeDayKey(g, basis);
  return key !== null && isInInvoicingPeriod(key, period);
}

export type GuaranteePeriodSummary = {
  count: number;
  taken: CurrencyTotals;
  charged: CurrencyTotals;
  returned: CurrencyTotals;
};

/** Tomado, cobrado y devuelto de un conjunto de garantías, por moneda (nunca sumadas entre sí). */
export function summarizeGuarantees(list: GuaranteeLike[]): GuaranteePeriodSummary {
  return {
    count: list.length,
    taken: sumByCurrency(list),
    charged: sumByCurrency(list.map((g) => ({ amount: g.guaranteeChargedAmount ?? 0, currency: g.currency }))),
    returned: sumByCurrency(list.map((g) => ({ amount: g.guaranteeReturnedAmount ?? 0, currency: g.currency }))),
  };
}

/** Query string del CSV para el período de la pantalla (un mes viaja como rango). */
export function guaranteeExportQuery(period: InvoicingPeriod, basis: GuaranteeDateBasis): string {
  const params = new URLSearchParams();
  if (period.kind !== "all") {
    const range = period.kind === "range" ? period : initialInvoicingRange(period, new Date());
    if (range.from) params.set("from", range.from);
    if (range.to) params.set("to", range.to);
    params.set("basis", basis);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Inverso de `guaranteeExportQuery`. Sin `from` ni `to` válidos = todo el historial. */
export function parseGuaranteeExportQuery(params: URLSearchParams): {
  period: InvoicingPeriod;
  basis: GuaranteeDateBasis;
} {
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const basis: GuaranteeDateBasis = params.get("basis") === "resolved" ? "resolved" : "taken";
  const validFrom = DAY_KEY.test(from) ? from : "";
  const validTo = DAY_KEY.test(to) ? to : "";
  if (!validFrom && !validTo) return { period: { kind: "all" }, basis };
  return { period: { kind: "range", from: validFrom, to: validTo }, basis };
}

export type GuaranteeCsvSource = GuaranteeLike & {
  description: string;
  paymentMethodName: string;
  paymentMethodNote: string | null;
  rentalClientName: string | null;
  rentalBookingId: string | null;
  roomBookingLabel: string | null;
  guaranteeResolvedByName: string | null;
  createdByName: string;
};

export const GUARANTEE_CSV_HEADER = [
  "Fecha de toma",
  "Detalle",
  "Reserva",
  "N° de reserva",
  "Cuenta",
  "Moneda",
  "Tomado",
  "Estado",
  "Fecha de resolución",
  "Cobrado",
  "Devuelto",
  "Resuelto por",
  "Cargado por",
];

/** Filas del CSV (sin el encabezado), de la garantía más nueva a la más vieja. */
export function guaranteeCsvRows(list: GuaranteeCsvSource[]): (string | number)[][] {
  return [...list]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((g) => [
      formatDateTime(g.createdAt),
      g.description,
      g.rentalClientName ?? g.roomBookingLabel ?? "",
      g.rentalBookingId ?? "",
      g.paymentMethodName + (g.paymentMethodNote ? ` (${g.paymentMethodNote})` : ""),
      g.currency.toUpperCase(),
      g.amount,
      g.guaranteeResolvedAt ? "Resuelta" : "Activa",
      g.guaranteeResolvedAt ? formatDateTime(g.guaranteeResolvedAt) : "",
      g.guaranteeResolvedAt ? (g.guaranteeChargedAmount ?? 0) : "",
      g.guaranteeResolvedAt ? (g.guaranteeReturnedAmount ?? 0) : "",
      g.guaranteeResolvedByName ?? "",
      g.createdByName,
    ]);
}
