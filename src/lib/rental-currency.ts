/**
 * Reserva en dólares (v277). Puro, sin `server-only`: lo usan las pantallas y
 * las acciones.
 *
 * Decisiones del dueño (23/12/2026):
 * - Se pasa a mano, reserva por reserva («Pasar a dólares» en el ícono $), y
 *   se puede volver a pesos.
 * - Con `pricing.currency = "usd"`, total, seña, paga, saldo y el resto de los
 *   importes del contrato son US$ (ver `ContractPricing`).
 * - Las líneas de pago siguen guardando pesos en `amount` (es lo que va a
 *   Caja, que nunca mezcla monedas) y aparte lo que valen en dólares
 *   (`usdValue`), congelado al cargarlas: un pago en dólares vale lo que se
 *   pagó en dólares; uno en pesos, al dólar de precios del día del pago.
 * - El dólar de precios (blue, `getPricingFx`) nunca se mezcla con el de Caja.
 */
import {
  computeBalance,
  formatMoney,
  paidTotal,
  usdPaymentDetail,
  roundMoney,
  type ContractPricing,
  type RentalPayment,
} from "@/lib/contract";
import type { Currency } from "@/lib/currency";

export function pricingCurrency(pricing: unknown): Currency {
  return (pricing as ContractPricing | null)?.currency === "usd" ? "usd" : "ars";
}

export function isUsdPricing(pricing: unknown): boolean {
  return pricingCurrency(pricing) === "usd";
}

const round = (n: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
};

/** Pesos → dólares al `rate`, con `decimals` decimales. */
export function toUsd(ars: number, rate: number, decimals = 2): number {
  return round(ars / rate, decimals);
}

/** Dólares → pesos enteros al `rate`. */
export function toArs(usd: number, rate: number): number {
  return Math.round(usd * rate);
}

/**
 * Lo que una línea salda en dólares: lo pagado en dólares (`usdAmount`, antes
 * del % del medio), si no el valor congelado (`usdValue`), si no sus pesos al
 * dólar de respaldo (el de la conversión). 0 sin ninguno.
 */
export function lineUsdValue(line: RentalPayment, fallbackRate: number | null | undefined): number {
  if (line.usdAmount != null) return line.usdAmount;
  if (line.usdValue != null) return line.usdValue;
  return fallbackRate != null && fallbackRate > 0 ? toUsd(line.amount, fallbackRate) : 0;
}

/**
 * Congela en la línea lo que vale en dólares (`usdValue`/`usdValueRate`). Un
 * pago en dólares usa su propia cotización; uno en pesos, `rate` (el dólar de
 * precios del día del pago). Sin `rate`, la línea queda igual.
 */
export function stampUsdValue(line: RentalPayment, rate: number | null | undefined): RentalPayment {
  if (line.usdAmount != null) {
    return { ...line, usdValue: line.usdAmount, usdValueRate: line.exchangeRate ?? rate ?? undefined };
  }
  if (rate == null || !(rate > 0)) return line;
  return { ...line, usdValue: toUsd(line.amount, rate), usdValueRate: rate };
}

/**
 * Una línea cuyo `amount` cambió (confirmar el medio de un cobro, v212):
 * vuelve a calcular su valor en dólares con la misma cotización. En una
 * reserva en pesos no toca nada.
 */
export function restampUsdValue(line: RentalPayment, pricing: ContractPricing): RentalPayment {
  if (!isUsdPricing(pricing)) return line;
  return stampUsdValue(line, line.usdValueRate ?? pricing.usdRate);
}

/** "Paga" en la moneda del contrato (sin garantías). */
export function contractPaidTotal(pricing: ContractPricing, payments: RentalPayment[]): number {
  if (!isUsdPricing(pricing)) return paidTotal(payments);
  return roundMoney(payments.filter((p) => !p.isGuarantee).reduce((a, p) => a + lineUsdValue(p, pricing.usdRate), 0));
}

/**
 * Contrato con la lista de pagos nueva: "Paga" y, si hay total, el saldo,
 * en la moneda del contrato. Lo usan todos los que agregan, sacan o cambian
 * una línea de pago fuera de la entrega/devolución.
 */
export function withPaymentLines(pricing: ContractPricing, payments: RentalPayment[]): ContractPricing {
  const paid = contractPaidTotal(pricing, payments);
  const next: ContractPricing = { ...pricing, payments, paid };
  if (pricing.total != null) {
    next.balance = computeBalance({ total: pricing.total, sena: pricing.sena, paid }) ?? undefined;
  }
  return next;
}

/**
 * Una línea de pago como fila del acta y de la pantalla de firma: medio
 * (+%), aclaración y, en un contrato en pesos, lo cobrado. En un contrato en
 * dólares (v278) el valor es lo que salda en dólares y lo cobrado de verdad
 * va en la etiqueta: «Transferencia ($ 170.550)» → US$ 100,03.
 */
export function paymentLineRow(
  pay: RentalPayment,
  currency: Currency,
  fallbackRate?: number | null,
): { label: string; value: string } {
  const method = pay.adjustmentPercent
    ? `${pay.methodName} (${pay.adjustmentPercent > 0 ? "+" : ""}${pay.adjustmentPercent}%)`
    : pay.methodName;
  const note = pay.note ? ` — ${pay.note}` : "";
  const usdDetail = usdPaymentDetail(pay);
  if (currency === "usd") {
    const charged = usdDetail ?? formatMoney(pay.adjustedAmount, "ars");
    return { label: `${method}${note} (${charged})`, value: formatMoney(lineUsdValue(pay, fallbackRate), "usd") };
  }
  return { label: `${method}${note}${usdDetail ? ` (${usdDetail})` : ""}`, value: formatMoney(pay.adjustedAmount, "ars") };
}

/** Importes del contrato que se pasan de moneda (con sus decimales en dólares). */
const MONEY_FIELDS: { key: keyof ContractPricing; usdDecimals: number }[] = [
  { key: "dailyRate", usdDecimals: 2 },
  { key: "deductible", usdDecimals: 0 },
  { key: "deposit", usdDecimals: 0 },
  { key: "extraKmRate", usdDecimals: 2 },
  { key: "kmPackPrice", usdDecimals: 2 },
  { key: "extraHourRate", usdDecimals: 2 },
  { key: "accessoriesAmount", usdDecimals: 2 },
  { key: "sena", usdDecimals: 2 },
];

export type CurrencyConversionInput = {
  pricing: ContractPricing | null;
  /** Total de la orden de VikRentCar (pesos), si el contrato no tiene total. */
  bookingTotal: number | null;
  /** Dólar de precios de hoy. */
  rate: number;
  /** Dólar de precios del día de cada pago (por `cashMovementId`); sin dato, `rate`. */
  lineRate?: (line: RentalPayment) => number | null;
  /** Total a mano en la moneda nueva; sin dar, el convertido. */
  total?: number | null;
};

export type CurrencyConversion =
  | { error: string }
  | { pricing: ContractPricing; previousTotal: number; newTotal: number };

function convertFields(
  p: ContractPricing,
  conv: (n: number, usdDecimals: number) => number,
): ContractPricing {
  const next: ContractPricing = { ...p };
  for (const { key, usdDecimals } of MONEY_FIELDS) {
    const v = p[key];
    if (typeof v === "number") (next as Record<string, unknown>)[key] = conv(v, usdDecimals);
  }
  if (p.discount) next.discount = { ...p.discount, amount: conv(p.discount.amount, 2) };
  if (p.writeOff) next.writeOff = { ...p.writeOff, amount: conv(p.writeOff.amount, 2) };
  return next;
}

function checkInput(input: CurrencyConversionInput): { totalBefore: number } | { error: string } {
  const totalBefore = input.pricing?.total ?? input.bookingTotal;
  if (totalBefore == null || !(totalBefore > 0)) {
    return { error: "La reserva no tiene precio: cargalo en «Precio y extras» antes de cambiar la moneda." };
  }
  if (!(input.rate > 0)) return { error: "No hay dólar de precios: cargalo en Vehículos → Tarifas → Precios en USD." };
  if (input.total != null && !(input.total > 0)) return { error: "El total tiene que ser mayor a cero." };
  return { totalBefore };
}

/**
 * Pasa el contrato a dólares al dólar de precios de hoy: el total a dólares
 * enteros (o el que se escribió a mano), el resto con centavos y la
 * franquicia a dólares enteros. Cada pago ya cargado queda con su valor en
 * dólares al dólar del día en que se pagó. Sin contrato, lo arma con el total
 * de la orden.
 */
export function convertPricingToUsd(input: CurrencyConversionInput): CurrencyConversion {
  const checked = checkInput(input);
  if ("error" in checked) return checked;
  const base: ContractPricing = { ...(input.pricing ?? {}) };
  if (isUsdPricing(base)) return { error: "La reserva ya está en dólares." };
  const rate = input.rate;

  const next = convertFields(base, (n, d) => toUsd(n, rate, d));
  next.currency = "usd";
  next.usdRate = rate;
  next.total = input.total ?? toUsd(checked.totalBefore, rate, 0);
  if (base.payments) {
    next.payments = base.payments.map((l) => (l.usdValue != null ? l : stampUsdValue(l, input.lineRate?.(l) ?? rate)));
  }
  return { pricing: finishConversion(base, next), previousTotal: checked.totalBefore, newTotal: next.total };
}

/**
 * Vuelve el contrato a pesos al dólar de precios de hoy (pesos enteros). Los
 * pagos ya están en pesos (`amount`): "Paga" vuelve a ser su suma.
 */
export function convertPricingToArs(input: CurrencyConversionInput): CurrencyConversion {
  const checked = checkInput(input);
  if ("error" in checked) return checked;
  const base: ContractPricing = { ...(input.pricing ?? {}) };
  if (!isUsdPricing(base)) return { error: "La reserva ya está en pesos." };
  const rate = input.rate;

  const next = convertFields(base, (n) => toArs(n, rate));
  delete next.currency;
  delete next.usdRate;
  next.total = input.total ?? toArs(checked.totalBefore, rate);
  return { pricing: finishConversion(base, next), previousTotal: checked.totalBefore, newTotal: next.total };
}

/** "Paga" y saldo en la moneda nueva. */
function finishConversion(before: ContractPricing, next: ContractPricing): ContractPricing {
  const payments = next.payments ?? [];
  if (before.paid != null || payments.length > 0) next.paid = contractPaidTotal(next, payments);
  const balance = computeBalance({ total: next.total, sena: next.sena, paid: next.paid });
  if (balance != null) next.balance = balance;
  return next;
}

/**
 * Lo que falta para pasar a dólares o volver a pesos: solo una reserva que
 * todavía no se entregó (después, el contrato y el acta firmados ya tienen su moneda).
 */
export function currencyChangeBlock(status: string): string | null {
  return status === "reserved" ? null : "La moneda solo se cambia antes de la entrega.";
}

/** Aviso en una reserva en dólares antes de la entrega (v278). */
export const USD_RENTAL_NOTICE =
  "Reserva en dólares: el contrato y las actas salen en US$. Para volver a pesos, ícono $ → Moneda.";

/** Aviso en una reserva en dólares ya entregada (v279). */
export const USD_RENTAL_ACTIVE_NOTICE =
  "Reserva en dólares: la devolución, las extensiones y el acta salen en US$. Un pago en pesos salda lo que vale al dólar de precios del día en que se paga.";
