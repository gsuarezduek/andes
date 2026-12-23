import { describe, expect, it } from "vitest";
import type { ContractPricing, RentalPayment } from "@/lib/contract";
import {
  contractPaidTotal,
  convertPricingToArs,
  convertPricingToUsd,
  currencyChangeBlock,
  lineUsdValue,
  pricingCurrency,
  restampUsdValue,
  stampUsdValue,
  withPaymentLines,
} from "@/lib/rental-currency";
import { computeRentalPayments } from "@/lib/rental-payments";

const pesoLine = (amount: number, extra: Partial<RentalPayment> = {}): RentalPayment => ({
  methodName: "Transferencia",
  amount,
  adjustedAmount: amount,
  ...extra,
});

describe("reserva en dólares (v277)", () => {
  it("sin moneda es pesos", () => {
    expect(pricingCurrency(null)).toBe("ars");
    expect(pricingCurrency({ total: 10 })).toBe("ars");
    expect(pricingCurrency({ total: 10, currency: "usd" })).toBe("usd");
  });

  it("un pago en pesos vale sus pesos al dólar del día; uno en dólares, lo pagado en dólares", () => {
    const pesos = stampUsdValue(pesoLine(170_500), 1705);
    expect(pesos.usdValue).toBe(100);
    expect(pesos.usdValueRate).toBe(1705);
    const dollars = stampUsdValue(pesoLine(150_000, { usdAmount: 100, exchangeRate: 1500 }), 1705);
    expect(dollars.usdValue).toBe(100);
    expect(dollars.usdValueRate).toBe(1500);
    // Sin dólar del día, la línea queda igual.
    expect(stampUsdValue(pesoLine(1000), null).usdValue).toBeUndefined();
  });

  it("el valor congelado manda sobre el dólar de respaldo", () => {
    expect(lineUsdValue(pesoLine(170_500, { usdValue: 100 }), 2000)).toBe(100);
    expect(lineUsdValue(pesoLine(200_000), 2000)).toBe(100);
    expect(lineUsdValue(pesoLine(200_000), null)).toBe(0);
  });

  it("«Paga» y saldo se recalculan en la moneda del contrato, sin garantías", () => {
    const usd: ContractPricing = { currency: "usd", usdRate: 1700, total: 500 };
    const lines = [
      pesoLine(170_000, { usdValue: 100 }),
      pesoLine(1_000_000, { usdValue: 600, isGuarantee: true }),
      pesoLine(150_000, { usdAmount: 100, exchangeRate: 1500 }),
    ];
    expect(contractPaidTotal(usd, lines)).toBe(200);
    const next = withPaymentLines(usd, lines);
    expect(next.paid).toBe(200);
    expect(next.balance).toBe(300);
    // En pesos, como siempre: suma de `amount`.
    expect(withPaymentLines({ total: 500_000 }, lines).paid).toBe(320_000);
  });

  it("confirmar el medio de un cobro recalcula su valor en dólares con la misma cotización", () => {
    const usd: ContractPricing = { currency: "usd", usdRate: 1700 };
    const line = pesoLine(160_000, { usdValue: 100, usdValueRate: 1600 });
    expect(restampUsdValue({ ...line, amount: 80_000 }, usd).usdValue).toBe(50);
    expect(restampUsdValue({ ...line, amount: 80_000 }, {}).usdValue).toBe(100);
  });

  it("pasa el contrato a dólares: total entero, pagos al dólar de su día", () => {
    const pricing: ContractPricing = {
      total: 1_000_000,
      dailyRate: 250_000,
      days: 4,
      deductible: 850_000,
      paid: 300_000,
      balance: 700_000,
      discount: { amount: 100_000, percent: 10 },
      payments: [
        pesoLine(160_000, { cashMovementId: "a" }),
        pesoLine(140_000, { cashMovementId: "b" }),
      ],
    };
    const res = convertPricingToUsd({
      pricing,
      bookingTotal: 900_000,
      rate: 1700,
      lineRate: (l) => (l.cashMovementId === "a" ? 1600 : null),
    });
    if ("error" in res) throw new Error(res.error);
    const p = res.pricing;
    expect(p.currency).toBe("usd");
    expect(p.usdRate).toBe(1700);
    expect(p.total).toBe(588);
    expect(res.previousTotal).toBe(1_000_000);
    expect(p.dailyRate).toBe(147.06);
    expect(p.days).toBe(4);
    expect(p.deductible).toBe(500);
    expect(p.discount).toEqual({ amount: 58.82, percent: 10 });
    expect(p.payments!.map((l) => l.usdValue)).toEqual([100, 82.35]);
    expect(p.payments![0].amount).toBe(160_000);
    expect(p.paid).toBe(182.35);
    expect(p.balance).toBe(405.65);
  });

  it("un total a mano manda sobre el convertido", () => {
    const res = convertPricingToUsd({ pricing: { total: 1_000_000 }, bookingTotal: null, rate: 1700, total: 600 });
    if ("error" in res) throw new Error(res.error);
    expect(res.pricing.total).toBe(600);
    expect(res.pricing.balance).toBe(600);
    expect(res.pricing.paid).toBeUndefined();
  });

  it("sin contrato, arma uno con el total de la orden", () => {
    const res = convertPricingToUsd({ pricing: null, bookingTotal: 850_000, rate: 1700 });
    if ("error" in res) throw new Error(res.error);
    expect(res.pricing).toEqual({ currency: "usd", usdRate: 1700, total: 500, balance: 500 });
  });

  it("no convierte sin precio, sin dólar, ni dos veces", () => {
    expect(convertPricingToUsd({ pricing: null, bookingTotal: null, rate: 1700 })).toHaveProperty("error");
    expect(convertPricingToUsd({ pricing: { total: 10 }, bookingTotal: null, rate: 0 })).toHaveProperty("error");
    expect(
      convertPricingToUsd({ pricing: { total: 10, currency: "usd" }, bookingTotal: null, rate: 1700 }),
    ).toHaveProperty("error");
    expect(convertPricingToArs({ pricing: { total: 10 }, bookingTotal: null, rate: 1700 })).toHaveProperty("error");
  });

  it("vuelve a pesos: «Paga» es otra vez la suma de los pesos que entraron", () => {
    const res = convertPricingToArs({
      pricing: {
        currency: "usd",
        usdRate: 1700,
        total: 588,
        dailyRate: 147.06,
        paid: 182.35,
        payments: [pesoLine(160_000, { usdValue: 100 }), pesoLine(140_000, { usdValue: 82.35 })],
      },
      bookingTotal: null,
      rate: 1800,
    });
    if ("error" in res) throw new Error(res.error);
    const p = res.pricing;
    expect(p.currency).toBeUndefined();
    expect(p.usdRate).toBeUndefined();
    expect(p.total).toBe(1_058_400);
    expect(p.dailyRate).toBe(264_708);
    expect(p.paid).toBe(300_000);
    expect(p.balance).toBe(758_400);
  });

  it("el resumen de pagos sale en la moneda del contrato", () => {
    const payments = computeRentalPayments({
      pricing: { currency: "usd", usdRate: 1700, total: 500, paid: 100, balance: 400 },
      bookingTotal: null,
      bookingPaid: null,
    } as never);
    expect(payments.currency).toBe("usd");
    expect(payments.usdRate).toBe(1700);
    expect(payments.totalRef).toBe(500);
    expect(payments.balance).toBe(400);
    // Lo pagado en la web (pesos) se pasa al dólar de la conversión.
    const fromWeb = computeRentalPayments({
      pricing: { currency: "usd", usdRate: 1700, total: 500 },
      bookingTotal: null,
      bookingPaid: 170_000,
    } as never);
    expect(fromWeb.paidSoFar).toBe(100);
  });

  it("la moneda solo se cambia antes de la entrega", () => {
    expect(currencyChangeBlock("reserved")).toBeNull();
    expect(currencyChangeBlock("active")).not.toBeNull();
  });
});
