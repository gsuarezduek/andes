import { describe, it, expect } from "vitest";
import type { RentalPayment } from "@/lib/contract";
import { paidTotal, paymentAdjustedAmount } from "@/lib/contract";
import {
  applyCashDiscountPlan,
  isCashDiscountCandidate,
  planCashDiscountFix,
  undoCashDiscountLine,
  type CashDiscountAccount,
} from "@/lib/cash-discount-fix";

const CASH: CashDiscountAccount = { id: "cash", name: "Efectivo", percent: 10 };

function cash(amount: number, extra: Partial<RentalPayment> = {}): RentalPayment {
  return { methodId: "cash", methodName: "Efectivo", amount, adjustedAmount: amount, cashMovementId: "m1", ...extra };
}

describe("planCashDiscountFix", () => {
  it("el caso típico: cobró 135.000 de un saldo de 150.000 → la línea cancela 150.000", () => {
    const res = planCashDiscountFix([cash(135_000)], 15_000, CASH);
    expect("plan" in res).toBe(true);
    if (!("plan" in res)) return;
    expect(res.plan).toMatchObject({
      index: 0,
      charged: 135_000,
      previousAmount: 135_000,
      nextAmount: 150_000,
      nextAdjustmentPercent: -10,
      reduction: 15_000,
      balanceAfter: 0,
      closesBalance: true,
    });
    // Coherente con v145: la base con −10% da lo cobrado.
    expect(paymentAdjustedAmount(res.plan.nextAmount, res.plan.nextAdjustmentPercent)).toBe(135_000);
  });

  it("vuelto redondeado: cobró 137.000 de 152.300 (10% = 137.070) → igual cierra el saldo", () => {
    const res = planCashDiscountFix([cash(137_000)], 15_300, CASH);
    if (!("plan" in res)) throw new Error(res.error);
    expect(res.plan.closesBalance).toBe(true);
    expect(res.plan.nextAmount).toBe(152_300);
    expect(res.plan.balanceAfter).toBe(0);
  });

  it("si el descuento no alcanza para todo el saldo, lo baja en parte", () => {
    // Saldo 50.000 y un pago de 90.000 en efectivo: con descuento cancela 100.000 → baja 10.000.
    const res = planCashDiscountFix([cash(90_000)], 50_000, CASH);
    if (!("plan" in res)) throw new Error(res.error);
    expect(res.plan.closesBalance).toBe(false);
    expect(res.plan.reduction).toBe(10_000);
    expect(res.plan.balanceAfter).toBe(40_000);
  });

  it("no aplica si dejaría saldo a favor del cliente", () => {
    const res = planCashDiscountFix([cash(300_000)], 5_000, CASH);
    expect(res).toEqual({ error: "El 10% de descuento sobre los pagos en Efectivo no coincide con el saldo pendiente." });
  });

  it("elige, entre varias líneas en efectivo, la que cierra el saldo", () => {
    const res = planCashDiscountFix([cash(45_000, { cashMovementId: "a" }), cash(135_000, { cashMovementId: "b" })], 15_000, CASH);
    if (!("plan" in res)) throw new Error(res.error);
    expect(res.plan.index).toBe(1);
  });

  it("sin saldo o sin % configurado no hay nada que hacer", () => {
    expect(planCashDiscountFix([cash(135_000)], 0, CASH)).toEqual({ error: "La reserva no tiene saldo pendiente." });
    expect(planCashDiscountFix([cash(135_000)], null, CASH)).toEqual({ error: "La reserva no tiene saldo pendiente." });
    expect("error" in planCashDiscountFix([cash(135_000)], 15_000, { ...CASH, percent: 0 })).toBe(true);
  });

  it("respeta el % propio que ya tuviera la línea", () => {
    // Cuenta con +5% de recargo: base 100.000 → cobró 105.000. Con −10% más, la base sale de 105.000 / 0,95.
    const p = cash(100_000, { adjustmentPercent: 5, adjustedAmount: 105_000 });
    const res = planCashDiscountFix([p], 10_526.32, CASH);
    if (!("plan" in res)) throw new Error(res.error);
    expect(res.plan.nextAdjustmentPercent).toBe(-5);
    expect(res.plan.closesBalance).toBe(true);
  });
});

describe("isCashDiscountCandidate", () => {
  it("descarta garantías, dólares, otra cuenta, sin confirmar y las que ya tienen descuento", () => {
    expect(isCashDiscountCandidate(cash(1000), CASH)).toBe(true);
    expect(isCashDiscountCandidate(cash(1000, { isGuarantee: true }), CASH)).toBe(false);
    expect(isCashDiscountCandidate(cash(1000, { usdAmount: 1, exchangeRate: 1000 }), CASH)).toBe(false);
    expect(isCashDiscountCandidate(cash(1000, { methodId: "card", methodName: "Tarjeta" }), CASH)).toBe(false);
    expect(isCashDiscountCandidate(cash(1000, { unconfirmed: true }), CASH)).toBe(false);
    expect(isCashDiscountCandidate(cash(1000, { discountPercent: 10, adjustmentPercent: -10 }), CASH)).toBe(false);
    // Pago de cuando la cuenta descontaba siempre (antes de v304).
    expect(isCashDiscountCandidate(cash(1000, { adjustmentPercent: -10 }), CASH)).toBe(false);
  });

  it("sin methodId (líneas viejas) compara por nombre", () => {
    expect(isCashDiscountCandidate(cash(1000, { methodId: undefined }), CASH)).toBe(true);
    expect(isCashDiscountCandidate(cash(1000, { methodId: undefined, methodName: "Transferencia" }), CASH)).toBe(false);
  });
});

describe("applyCashDiscountPlan / undoCashDiscountLine", () => {
  it("aplica, suma a Paga sin tocar lo cobrado, y se puede deshacer", () => {
    const payments = [cash(30_000, { methodId: "bank", methodName: "Banco" }), cash(135_000)];
    const res = planCashDiscountFix(payments, 15_000, CASH);
    if (!("plan" in res)) throw new Error(res.error);
    const at = new Date("2026-12-12T15:00:00Z");
    const next = applyCashDiscountPlan(payments, res.plan, 10, { name: "Ana", at });

    expect(paidTotal(next)).toBe(180_000);
    expect(next[1]).toMatchObject({
      amount: 150_000,
      adjustedAmount: 135_000,
      adjustmentPercent: -10,
      discountPercent: 10,
      cashMovementId: "m1",
      discountAppliedLater: { byName: "Ana", at: at.toISOString(), previousAmount: 135_000, previousAdjustmentPercent: null },
    });
    expect(next[0]).toBe(payments[0]);

    const undone = undoCashDiscountLine(next[1]);
    expect(undone).toEqual(payments[1]);
  });
});

describe("descuento en efectivo en una reserva en dólares (v279)", () => {
  const usd = { fallbackRate: 1500 };

  it("compara el saldo en US$ con los pesos de la línea al dólar de su día y deja la línea saldando justo el saldo", () => {
    // Cobró $ 153.000 (10% de descuento sobre $ 170.000) a $ 1.700 → salda US$ 90; el saldo es US$ 10.
    const line = cash(153_000, { usdValue: 90, usdValueRate: 1700 });
    const res = planCashDiscountFix([line], 10, CASH, usd);
    if (!("plan" in res)) throw new Error(res.error);
    expect(res.plan).toMatchObject({
      nextAmount: 170_000,
      reduction: 10,
      balanceBefore: 10,
      balanceAfter: 0,
      closesBalance: true,
      nextUsdValue: 100,
    });
    const [applied] = applyCashDiscountPlan([line], res.plan, 10, { name: "Admin", at: new Date("2026-12-23T12:00:00Z") });
    expect(applied.usdValue).toBe(100);
    expect(applied.discountAppliedLater?.previousUsdValue).toBe(90);
    const undone = undoCashDiscountLine(applied);
    expect(undone.usdValue).toBe(90);
    expect(undone.amount).toBe(153_000);
  });

  it("sin dólar de la línea usa el de la conversión; un saldo que no cuadra no se ofrece", () => {
    const res = planCashDiscountFix([cash(135_000)], 10, CASH, usd);
    if (!("plan" in res)) throw new Error(res.error);
    expect(res.plan.closesBalance).toBe(true);
    expect(res.plan.nextUsdValue).toBe(100);
    const far = planCashDiscountFix([cash(135_000)], 50, CASH, usd);
    expect("plan" in far && far.plan.closesBalance).toBe(false);
  });
});
