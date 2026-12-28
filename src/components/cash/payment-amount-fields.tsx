"use client";

import { TextField } from "@/components/ui/fields";
import { CurrencyToggle } from "@/components/cash/currency-toggle";
import {
  formatMoney,
  paymentAdjustedAmount,
  usdPaymentAmounts,
  type RentalPayment,
} from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { parseDecimal } from "@/lib/number-input";

export type PaymentAmountState = { currency: Currency; amount: string; rate: string };

type MethodForPayment = {
  id: string;
  name: string;
  adjustmentPercent?: number;
  /** Ver `PaymentMethod.optionalDiscountPercent`: descuento que se elige por pago. */
  optionalDiscountPercent?: number;
  requiresNote?: boolean;
};

/**
 * % que lleva la línea de pago: el del medio (que se aplica siempre) menos el
 * descuento opcional, si el empleado lo marcó. Sin descuento, el del medio
 * tal cual (mismo valor que antes de existir el descuento opcional).
 */
export function effectiveAdjustmentPercent(
  method: Pick<MethodForPayment, "adjustmentPercent" | "optionalDiscountPercent"> | undefined,
  applyDiscount: boolean,
): number | undefined {
  if (!method) return undefined;
  if (!applyDiscount || !method.optionalDiscountPercent) return method.adjustmentPercent;
  return (method.adjustmentPercent ?? 0) - method.optionalDiscountPercent;
}

/**
 * Cómo se lista un medio al cargar un pago de una reserva: con el % que se
 * aplica siempre y, si ofrece uno, el descuento que se puede elegir.
 */
export function paymentMethodOptionLabel(
  m: Pick<MethodForPayment, "name" | "adjustmentPercent" | "optionalDiscountPercent">,
): string {
  const parts = [
    m.adjustmentPercent ? `${m.adjustmentPercent > 0 ? "+" : ""}${m.adjustmentPercent}%` : null,
    m.optionalDiscountPercent ? `−${m.optionalDiscountPercent}% opcional` : null,
  ].filter(Boolean);
  return parts.length > 0 ? `${m.name} (${parts.join(", ")})` : m.name;
}

/** Estado inicial: pesos, sin importe, con la cotización de referencia ya cargada. */
export function emptyPaymentAmount(usdRate: number | null): PaymentAmountState {
  return { currency: "ars", amount: "", rate: usdRate != null ? String(usdRate) : "" };
}

/** ¿Hay un importe (y, en dólares, una cotización) válido para confirmar? */
export function isPaymentAmountReady(state: PaymentAmountState): boolean {
  const amount = parseDecimal(state.amount) ?? 0;
  if (amount <= 0) return false;
  if (state.currency === "usd") return (parseDecimal(state.rate) ?? 0) > 0;
  return true;
}

/**
 * Arma la línea de pago (`RentalPayment`) a partir del medio elegido y lo
 * tipeado. En dólares, `amount`/`adjustedAmount` quedan en el equivalente en
 * pesos a la cotización pactada (así saldo y "Paga" no cambian) y se guardan
 * `usdAmount`/`exchangeRate`. `null` si todavía no está completo.
 */
export function buildPayment(
  method: MethodForPayment,
  state: PaymentAmountState,
  opts: {
    note: string;
    isGuarantee: boolean;
    needsInvoice?: boolean;
    invoicingName?: string;
    invoicingCuit?: string;
    /** El empleado marcó "Aplicar descuento" (ver `OptionalDiscountCheckbox`). Nunca en una garantía. */
    applyDiscount?: boolean;
  },
): RentalPayment | null {
  if (!isPaymentAmountReady(state)) return null;
  if (method.requiresNote && !opts.note.trim()) return null;
  if (opts.needsInvoice && (!opts.invoicingName?.trim() || !opts.invoicingCuit?.trim())) return null;
  const amount = parseDecimal(state.amount) ?? 0;
  const discount = opts.applyDiscount && !opts.isGuarantee ? method.optionalDiscountPercent : undefined;
  const pct = effectiveAdjustmentPercent(method, !!discount);
  const base = {
    methodId: method.id,
    methodName: method.name,
    adjustmentPercent: pct,
    discountPercent: discount || undefined,
    note: method.requiresNote ? opts.note.trim() : undefined,
    isGuarantee: opts.isGuarantee || undefined,
    needsInvoice: opts.needsInvoice || undefined,
    invoicingName: opts.needsInvoice ? opts.invoicingName!.trim() : undefined,
    invoicingCuit: opts.needsInvoice ? opts.invoicingCuit!.trim() : undefined,
  };
  if (state.currency === "usd") {
    const rate = parseDecimal(state.rate) ?? 0;
    const usd = usdPaymentAmounts(amount, rate, pct);
    return { ...base, amount: usd.amount, adjustedAmount: usd.adjustedAmount, usdAmount: amount, exchangeRate: rate };
  }
  return { ...base, amount, adjustedAmount: paymentAdjustedAmount(amount, pct) };
}

/**
 * Casilla "Aplicar X% de descuento" para una cuenta con descuento opcional
 * (ej. 10% por pagar el saldo en efectivo). Solo se muestra si la cuenta lo
 * ofrece. Al marcarla, el llamador precarga el importe con el saldo pendiente:
 * ese importe cancela el saldo y Caja registra lo cobrado con el descuento.
 */
export function OptionalDiscountCheckbox({
  idPrefix,
  percent,
  checked,
  onChange,
  agreedDiscount,
}: {
  idPrefix: string;
  percent: number | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** La reserva ya tiene un descuento acordado (v248): se avisa para no descontar dos veces. */
  agreedDiscount?: string | null;
}) {
  if (!percent) return null;
  return (
    <label htmlFor={`${idPrefix}_discount`} className="flex items-start gap-2 text-sm text-foreground/70">
      <input
        id={`${idPrefix}_discount`}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 rounded border-foreground/30"
      />
      <span>
        Aplicar {percent}% de descuento
        <span className="block text-xs text-foreground/50">
          El importe cancela el saldo; se cobra y entra a Caja con el descuento.
        </span>
        {agreedDiscount ? (
          <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">
            Ojo: la reserva ya tiene {agreedDiscount.charAt(0).toLowerCase()}
            {agreedDiscount.slice(1)} en el total. Marcala solo si este descuento va además de ese.
          </span>
        ) : null}
      </span>
    </label>
  );
}

/**
 * Importe a precargar al marcar el descuento: el saldo pendiente, en pesos.
 * `null` si no hay saldo positivo o el pago es en dólares (no se adivina la
 * conversión): el empleado tipea el importe.
 */
export function discountPrefill(state: PaymentAmountState, pendingBalance: number | null | undefined): PaymentAmountState | null {
  if (state.currency !== "ars" || pendingBalance == null || pendingBalance <= 0) return null;
  return { ...state, amount: String(pendingBalance) };
}

/**
 * Importe del pago en pesos o en dólares (con la cotización), compartido por
 * "Agregar pago" de la entrega/devolución y del detalle de la reserva.
 */
export function PaymentAmountFields({
  idPrefix,
  value,
  onChange,
  adjustmentPercent,
  amountLabel,
}: {
  idPrefix: string;
  value: PaymentAmountState;
  onChange: (next: PaymentAmountState) => void;
  adjustmentPercent?: number;
  /** Etiqueta del importe en pesos (por defecto "Importe"). */
  amountLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[7fr_3fr] gap-2">
        <TextField
          id={`${idPrefix}_amount`}
          label={value.currency === "usd" ? "Importe en dólares" : (amountLabel ?? "Importe")}
          type="text"
          inputMode="decimal"
          prefix={value.currency === "usd" ? "US$" : "$"}
          className={value.currency === "usd" ? "pl-12!" : ""}
          value={value.amount}
          onChange={(e) => onChange({ ...value, amount: e.target.value })}
        />
        <CurrencyToggle
          name={`${idPrefix}_currency`}
          value={value.currency}
          onChange={(currency) => onChange({ ...value, currency })}
        />
      </div>
      <PaymentRateAndTotal idPrefix={idPrefix} value={value} onChange={onChange} adjustmentPercent={adjustmentPercent} />
    </div>
  );
}

/**
 * La cotización (en dólares) y la línea «Se cobra» / «Equivale a» de un pago
 * de reserva, sin el campo del importe: el alta de Caja (v213) usa su propio
 * campo de monto grande y suma esto abajo.
 */
export function PaymentRateAndTotal({
  idPrefix,
  value,
  onChange,
  adjustmentPercent,
}: {
  idPrefix: string;
  value: PaymentAmountState;
  onChange: (next: PaymentAmountState) => void;
  adjustmentPercent?: number;
}) {
  const isUsd = value.currency === "usd";
  const amount = parseDecimal(value.amount) ?? 0;
  const rate = parseDecimal(value.rate) ?? 0;
  const usd = isUsd && amount > 0 && rate > 0 ? usdPaymentAmounts(amount, rate, adjustmentPercent) : null;
  const charged = isUsd ? null : paymentAdjustedAmount(amount, adjustmentPercent);

  return (
    <>
      {isUsd && (
        <TextField
          id={`${idPrefix}_rate`}
          label="Cotización (pesos por dólar)"
          hint="Viene precargada con el valor de referencia de Caja — corregila si acordaron otra."
          type="text"
          inputMode="decimal"
          prefix="$"
          value={value.rate}
          onChange={(e) => onChange({ ...value, rate: e.target.value })}
        />
      )}
      <p className="text-sm text-foreground/70">
        {isUsd ? (
          <>
            Equivale a:{" "}
            <span className="font-semibold text-foreground">{usd ? formatMoney(usd.adjustedAmount, "ars") : "—"}</span>
            {usd && (
              <span className="ml-1 text-xs text-foreground/50">
                ({formatMoney(amount, "usd")} × {formatMoney(rate, "ars")}
                {adjustmentPercent ? `, ${adjustmentPercent > 0 ? "+" : ""}${adjustmentPercent}% aplicado` : ""})
              </span>
            )}
          </>
        ) : (
          <>
            Se cobra: <span className="font-semibold text-foreground">{formatMoney(charged, "ars")}</span>
            {adjustmentPercent ? (
              <span className="ml-1 text-xs text-foreground/50">
                ({adjustmentPercent > 0 ? "+" : ""}
                {adjustmentPercent}% aplicado)
              </span>
            ) : null}
          </>
        )}
      </p>
    </>
  );
}
