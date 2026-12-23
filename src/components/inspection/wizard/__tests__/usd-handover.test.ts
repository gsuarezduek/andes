import { describe, expect, it } from "vitest";
import { getDictionary } from "@/lib/i18n";
import type { RentalPayment } from "@/lib/contract";
import { paymentLineRow } from "@/lib/rental-currency";
import { computeSettlement, rollupSettlement } from "@/lib/settlement";
import { draftPaidTotal, summaryConditions } from "../logic";
import type { Draft } from "../types";

const nbsp = (s: string) => s.replace(/ /g, " ");

const line = (amount: number, extra: Partial<RentalPayment> = {}): RentalPayment => ({
  methodName: "Transferencia",
  amount,
  adjustedAmount: amount,
  ...extra,
});

describe("entrega de una reserva en dólares (v278)", () => {
  const usd = { currency: "usd" as const, pricingFxRate: 1700 };

  it("«Paga» suma lo que salda cada línea en dólares: guardadas con su valor, nuevas al dólar de hoy", () => {
    const payments = [
      line(160_000, { usdValue: 100, cashMovementId: "a" }),
      line(170_000),
      line(150_000, { usdAmount: 100, exchangeRate: 1500 }),
      line(340_000, { isGuarantee: true }),
    ];
    expect(draftPaidTotal(payments, usd)).toBe(300);
    // En pesos, como siempre.
    expect(draftPaidTotal(payments, {})).toBe(480_000);
  });

  it("la fila de un pago muestra lo cobrado y lo que salda en dólares", () => {
    const peso = paymentLineRow(line(170_000, { adjustedAmount: 175_100, adjustmentPercent: 3, usdValue: 100 }), "usd");
    expect(nbsp(peso.label)).toBe("Transferencia (+3%) ($ 175.100)");
    expect(nbsp(peso.value)).toBe("US$ 100");
    const dollars = paymentLineRow(line(150_000, { usdAmount: 100, exchangeRate: 1500, methodName: "Efectivo" }), "usd");
    expect(nbsp(dollars.label)).toBe("Efectivo (US$ 100 × $ 1.500)");
    expect(nbsp(dollars.value)).toBe("US$ 100");
    // Un contrato en pesos no cambia.
    const ars = paymentLineRow(line(170_000, { note: "seña" }), "ars");
    expect(nbsp(ars.label)).toBe("Transferencia — seña");
    expect(nbsp(ars.value)).toBe("$ 170.000");
  });

  it("lo que firma el cliente sale en dólares", () => {
    const draft = {
      pricing: { dailyRate: "50", days: "4", extraKmRate: "0.35", total: "200", paid: "100", balance: "100" },
      unlimitedKm: false,
      insuranceUpgrade: false,
      accessoriesDesc: "",
      guaranteeForm: "",
      payments: [line(170_000)],
    } as unknown as Draft;
    const { conditions } = summaryConditions(draft, true, getDictionary("es"), null, usd);
    const rows = Object.fromEntries((conditions ?? []).map((c) => [nbsp(c.label), nbsp(c.value)]));
    expect(rows["Precio por día"]).toBe("US$ 50");
    expect(rows["Km extra (c/u)"]).toBe("US$ 0,35");
    expect(rows["Total a pagar"]).toBe("US$ 200");
    expect(rows["Transferencia ($ 170.000)"]).toBe("US$ 100");
    // En pesos, la etiqueta de siempre.
    const ars = summaryConditions(draft, true, getDictionary("es"), null);
    expect(ars.conditions?.some((c) => c.label === "Km extra ($ c/u)" && nbsp(c.value) === "$ 0,35")).toBe(true);
  });
});

describe("devolución de una reserva en dólares (v279)", () => {
  const usd = { currency: "usd" as const, pricingFxRate: 1700 };

  it("la liquidación que firma el cliente sale en dólares y cada pago con lo que salda", () => {
    const settlement = rollupSettlement({
      ...computeSettlement({
        handoverKm: 1000,
        returnKm: 1600,
        handoverFuel: 8,
        returnFuel: 8,
        pricing: { kmPerDay: 100, days: 5, extraKmRate: 0.3, deposit: 300 },
      }),
      payments: [line(51_000, { usdValue: 30, usdValueRate: 1700 })],
    });
    expect(settlement.extraKmCharge).toBe(30);
    const { settlementRows, balanceRows } = summaryConditions({} as Draft, false, getDictionary("es"), settlement, usd);
    const rows = Object.fromEntries([...(settlementRows ?? []), ...(balanceRows ?? [])].map((c) => [nbsp(c.label), nbsp(c.value)]));
    expect(rows["Km extra (100 km)"]).toBe("US$ 30");
    expect(rows["Saldo a cobrar"]).toBe("US$ 30");
    expect(rows["Depósito a devolver"]).toBe("US$ 300");
    expect(rows["Transferencia ($ 51.000)"]).toBe("US$ 30");
    // En pesos, igual que antes.
    const ars = summaryConditions({} as Draft, false, getDictionary("es"), settlement);
    expect(ars.balanceRows?.some((c) => c.label === "Transferencia" && nbsp(c.value) === "$ 51.000")).toBe(true);
  });
});
