import { describe, it, expect } from "vitest";
import {
  buildPayment,
  discountPrefill,
  effectiveAdjustmentPercent,
  emptyPaymentAmount,
  paymentMethodOptionLabel,
} from "@/components/cash/payment-amount-fields";
import { computeBalance, paidTotal } from "@/lib/contract";
import { paymentsToCashMovements } from "@/lib/cash";

const efectivo = { id: "pm-cash", name: "Efectivo", optionalDiscountPercent: 10 };
const ars = (amount: string) => ({ ...emptyPaymentAmount(null), amount });
const opts = { note: "", isGuarantee: false };

describe("effectiveAdjustmentPercent", () => {
  it("sin descuento marcado, el % del medio tal cual", () => {
    expect(effectiveAdjustmentPercent(efectivo, false)).toBeUndefined();
    expect(effectiveAdjustmentPercent({ adjustmentPercent: 5 }, false)).toBe(5);
  });

  it("con descuento, resta el % opcional al del medio", () => {
    expect(effectiveAdjustmentPercent(efectivo, true)).toBe(-10);
    expect(effectiveAdjustmentPercent({ adjustmentPercent: 5, optionalDiscountPercent: 10 }, true)).toBe(-5);
  });

  it("un medio sin descuento opcional no cambia aunque se marque", () => {
    expect(effectiveAdjustmentPercent({ adjustmentPercent: 3 }, true)).toBe(3);
  });
});

describe("buildPayment con descuento opcional", () => {
  it("total 100, seña 30: el pago de 70 en efectivo cancela el saldo y se cobran 63", () => {
    const payment = buildPayment(efectivo, ars("70"), { ...opts, applyDiscount: true })!;
    expect(payment).toMatchObject({ amount: 70, adjustedAmount: 63, adjustmentPercent: -10, discountPercent: 10 });
    expect(computeBalance({ total: 100, sena: 30, paid: paidTotal([payment]) })).toBe(0);
  });

  it("sin marcar la casilla no hay descuento", () => {
    const payment = buildPayment(efectivo, ars("30"), opts)!;
    expect(payment).toMatchObject({ amount: 30, adjustedAmount: 30 });
    expect(payment.discountPercent).toBeUndefined();
  });

  it("nunca se aplica a una garantía", () => {
    const payment = buildPayment(efectivo, ars("50000"), { ...opts, isGuarantee: true, applyDiscount: true })!;
    expect(payment).toMatchObject({ amount: 50_000, adjustedAmount: 50_000, isGuarantee: true });
    expect(payment.discountPercent).toBeUndefined();
  });

  it("Caja registra lo cobrado y aclara el descuento en la descripción", () => {
    const payment = buildPayment(efectivo, ars("70000"), { ...opts, applyDiscount: true })!;
    const [row] = paymentsToCashMovements([payment], {
      rentalId: "r1",
      createdById: "u1",
      createdByName: "Ivan",
      description: "Pago — Cliente",
    });
    expect(row).toMatchObject({ amount: 63_000, description: "Pago — Cliente (10% de descuento)" });
  });
});

describe("discountPrefill", () => {
  it("precarga el saldo pendiente en pesos", () => {
    expect(discountPrefill(ars(""), 70_000)).toMatchObject({ currency: "ars", amount: "70000" });
  });

  it("no precarga sin saldo, con saldo cero o en dólares", () => {
    expect(discountPrefill(ars(""), null)).toBeNull();
    expect(discountPrefill(ars(""), 0)).toBeNull();
    expect(discountPrefill({ currency: "usd", amount: "", rate: "1200" }, 70_000)).toBeNull();
  });
});

describe("paymentMethodOptionLabel", () => {
  it("muestra el % fijo y el descuento opcional", () => {
    expect(paymentMethodOptionLabel({ name: "Otro" })).toBe("Otro");
    expect(paymentMethodOptionLabel({ name: "Stripe", adjustmentPercent: 10 })).toBe("Stripe (+10%)");
    expect(paymentMethodOptionLabel({ name: "BBVA SAS", optionalDiscountPercent: 5 })).toBe("BBVA SAS (−5% opcional)");
  });
});
