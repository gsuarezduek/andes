/**
 * Aplicar después el descuento opcional por pagar en efectivo (v200).
 *
 * Caso: el cliente pagó el saldo en efectivo con el 10% de descuento (v145),
 * pero el pago se cargó sin la casilla "Aplicar descuento" (o antes de que la
 * cuenta Efectivo tuviera el %). La línea quedó con `amount` = lo cobrado
 * ($135.000), así que la reserva figura con un saldo de $15.000 que en
 * realidad es el descuento.
 *
 * El arreglo no toca lo cobrado (`adjustedAmount`, lo que entró a Caja):
 * recalcula la base hacia atrás con el % de descuento —mismo criterio que
 * `confirmCashMovementPaymentMethod`— para que la línea cancele el saldo.
 *
 * Pura y sin `server-only`: la usan las acciones, la lista de Caja y los tests.
 */
import { roundMoney, type ContractPricing, type RentalPayment } from "@/lib/contract";
import { isUsdPricing, lineUsdValue, toUsd } from "@/lib/rental-currency";

/** La cuenta con descuento opcional (Configuración → Medios de pago). */
export type CashDiscountAccount = { id: string; name: string; percent: number };

/** Margen por redondeo del vuelto: 1% de la base, mínimo $100. */
export function cashDiscountTolerance(base: number): number {
  return Math.max(100, roundMoney(base * 0.01));
}

/** Línea en efectivo, en pesos, sin descuento aplicado y que no es garantía. */
export function isCashDiscountCandidate(p: RentalPayment, account: CashDiscountAccount): boolean {
  if (p.isGuarantee || p.discountPercent || p.unconfirmed || p.usdAmount != null) return false;
  // Pagos de cuando la cuenta descontaba siempre (antes de v304): ya lo tienen.
  if ((p.adjustmentPercent ?? 0) < 0) return false;
  if (!(p.adjustedAmount > 0)) return false;
  return p.methodId ? p.methodId === account.id : p.methodName === account.name;
}

export type CashDiscountPlan = {
  /** Índice de la línea en `pricing.payments`. */
  index: number;
  /** Lo que entró a Caja (no cambia). */
  charged: number;
  previousAmount: number;
  /** Base nueva: lo que la línea pasa a cancelar del saldo. */
  nextAmount: number;
  nextAdjustmentPercent: number;
  /** Cuánto baja el saldo. */
  reduction: number;
  balanceBefore: number;
  balanceAfter: number;
  /** true si con el descuento la reserva queda sin saldo. */
  closesBalance: boolean;
  /**
   * Reserva en dólares (v279): saldos y `reduction` en US$ (las bases de la
   * línea siguen en pesos) y lo que pasa a saldar la línea en dólares.
   */
  nextUsdValue?: number;
};

/**
 * Reserva en dólares: el saldo es en US$ y cada línea en pesos vale al dólar
 * del día en que se pagó (`usdValueRate`; sin él, el de la conversión).
 */
export type CashDiscountUsd = { fallbackRate: number | null | undefined };

/** La opción en dólares de `planCashDiscountFix` para un contrato; nada en pesos. */
export function cashDiscountUsdOption(pricing: ContractPricing): CashDiscountUsd | undefined {
  return isUsdPricing(pricing) ? { fallbackRate: pricing.usdRate } : undefined;
}

export type CashDiscountPlanResult = { plan: CashDiscountPlan } | { error: string };

/**
 * Elige la línea en efectivo cuyo descuento mejor explica el saldo y calcula
 * cómo queda. Si con el descuento la base supera el saldo por poco (redondeo
 * del vuelto, dentro de `cashDiscountTolerance`), la línea cancela justo el
 * saldo; si lo supera por más, no se aplica (dejaría saldo a favor del cliente).
 */
export function planCashDiscountFix(
  payments: RentalPayment[],
  balance: number | null,
  account: CashDiscountAccount,
  usd?: CashDiscountUsd,
): CashDiscountPlanResult {
  if (balance == null || balance <= 0) return { error: "La reserva no tiene saldo pendiente." };
  if (!(account.percent > 0)) return { error: "La cuenta no tiene un % de descuento opcional." };

  const options: CashDiscountPlan[] = [];
  payments.forEach((p, index) => {
    if (!isCashDiscountCandidate(p, account)) return;
    const nextAdjustmentPercent = roundMoney((p.adjustmentPercent ?? 0) - account.percent);
    const factor = 1 + nextAdjustmentPercent / 100;
    if (!(factor > 0)) return;
    const discountedBase = roundMoney(p.adjustedAmount / factor);
    const increase = roundMoney(discountedBase - p.amount);
    if (increase <= 0) return;
    // En dólares se compara en pesos, al dólar de la línea.
    const rate = usd ? (p.usdValueRate ?? usd.fallbackRate) : null;
    if (usd && !(rate && rate > 0)) return;
    // Pesos enteros, como las líneas que se cargan en pesos.
    const balanceArs = rate ? Math.round(balance * rate) : balance;
    const tolerance = cashDiscountTolerance(discountedBase);
    if (increase > balanceArs + tolerance) return;
    const closes = Math.abs(increase - balanceArs) <= tolerance;
    const reductionArs = closes ? balanceArs : increase;
    // Lo que baja el saldo en la moneda del contrato: si cierra, justo el saldo.
    const reduction = !rate ? reductionArs : closes ? balance : toUsd(increase, rate);
    options.push({
      index,
      charged: p.adjustedAmount,
      previousAmount: p.amount,
      nextAmount: roundMoney(p.amount + reductionArs),
      nextAdjustmentPercent,
      reduction,
      balanceBefore: balance,
      balanceAfter: roundMoney(balance - reduction),
      closesBalance: closes,
      ...(rate ? { nextUsdValue: roundMoney(lineUsdValue(p, rate) + reduction) } : {}),
    });
  });

  if (options.length === 0) {
    const any = payments.some((p) => isCashDiscountCandidate(p, account));
    return {
      error: any
        ? `El ${account.percent}% de descuento sobre los pagos en ${account.name} no coincide con el saldo pendiente.`
        : `No hay pagos en ${account.name} sin descuento en esta reserva.`,
    };
  }
  // Primero las que cierran el saldo; entre ellas, la que más se acerca; a
  // igualdad, la última cargada.
  options.sort(
    (a, b) =>
      Number(b.closesBalance) - Number(a.closesBalance) ||
      Math.abs(a.reduction - a.balanceBefore) - Math.abs(b.reduction - b.balanceBefore) ||
      b.index - a.index,
  );
  return { plan: options[0] };
}

/** La lista de pagos con el descuento aplicado a la línea del plan. */
export function applyCashDiscountPlan(
  payments: RentalPayment[],
  plan: CashDiscountPlan,
  percent: number,
  by: { name: string; at: Date },
): RentalPayment[] {
  return payments.map((p, i) =>
    i !== plan.index
      ? p
      : {
          ...p,
          amount: plan.nextAmount,
          adjustmentPercent: plan.nextAdjustmentPercent,
          discountPercent: percent,
          ...(plan.nextUsdValue != null ? { usdValue: plan.nextUsdValue } : {}),
          discountAppliedLater: {
            byName: by.name,
            at: by.at.toISOString(),
            previousAmount: p.amount,
            previousAdjustmentPercent: p.adjustmentPercent ?? null,
            ...(plan.nextUsdValue != null ? { previousUsdValue: p.usdValue ?? null } : {}),
          },
        },
  );
}

/** Deshace un descuento aplicado después: la línea vuelve a como estaba. */
export function undoCashDiscountLine(p: RentalPayment): RentalPayment {
  if (!p.discountAppliedLater) return p;
  const prev = p.discountAppliedLater;
  const next: RentalPayment = { ...p, amount: prev.previousAmount };
  delete next.discountAppliedLater;
  delete next.discountPercent;
  if (prev.previousAdjustmentPercent != null) next.adjustmentPercent = prev.previousAdjustmentPercent;
  else delete next.adjustmentPercent;
  // Reserva en dólares (v279): vuelve el valor en dólares de antes.
  if (prev.previousUsdValue !== undefined) {
    if (prev.previousUsdValue != null) next.usdValue = prev.previousUsdValue;
    else delete next.usdValue;
  }
  return next;
}

/** Sufijo que suma al detalle del movimiento de Caja (mismo texto que v145). */
export function cashDiscountDescriptionSuffix(percent: number): string {
  return ` (${percent}% de descuento)`;
}
