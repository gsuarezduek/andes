import { describe, expect, it } from "vitest";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import {
  agreedDiscountFor,
  agreedDiscountLabel,
  discountAmountFor,
  discountInputFrom,
  discountInputFromRaw,
  discountPresets,
  quoteDiscountInput,
  readAgreedDiscount,
  sameDiscount,
} from "@/lib/agreed-discount";

describe("descuento acordado (v248)", () => {
  it("un % o un monto, nunca más que el subtotal", () => {
    expect(discountAmountFor(300_000, { mode: "percent", value: 5 })).toBe(15_000);
    expect(discountAmountFor(300_000, { mode: "amount", value: 20_000 })).toBe(20_000);
    expect(discountAmountFor(10_000, { mode: "amount", value: 20_000 })).toBe(10_000);
    expect(discountAmountFor(10_000, { mode: "percent", value: 150 })).toBe(10_000);
    expect(discountAmountFor(0, { mode: "percent", value: 5 })).toBe(0);
    expect(discountAmountFor(10_000, null)).toBe(0);
  });

  it("lo tipeado: vacío = sin descuento; texto, negativo raro o % de más = inválido", () => {
    expect(discountInputFromRaw("percent", "", null, parseAmount)).toBeNull();
    expect(discountInputFromRaw("percent", "0", null, parseAmount)).toBeNull();
    expect(discountInputFromRaw("percent", "5,5", "Efectivo", parseAmount)).toEqual({ mode: "percent", value: 5.5, label: "Efectivo" });
    expect(discountInputFromRaw("amount", "20.000", "", parseAmount)).toEqual({ mode: "amount", value: 20_000, label: null });
    expect(discountInputFromRaw("percent", "-10%", null, parseAmount)).toEqual({ mode: "percent", value: 10, label: null });
    expect(discountInputFromRaw("percent", "abc", null, parseAmount)).toBe("invalid");
    expect(discountInputFromRaw("percent", "120", null, parseAmount)).toBe("invalid");
  });

  it("lo que guarda la reserva y cómo vuelve al formulario", () => {
    const d = agreedDiscountFor(327_500, { mode: "percent", value: 5, label: "Transferencia o Cripto" });
    expect(d).toEqual({ amount: 16_375, percent: 5, label: "Transferencia o Cripto" });
    expect(discountInputFrom(d)).toEqual({ mode: "percent", value: 5, label: "Transferencia o Cripto" });
    expect(agreedDiscountFor(100, { mode: "amount", value: 0 })).toBeNull();
    expect(agreedDiscountLabel(d!)).toBe("Descuento (Transferencia o Cripto, −5 %)");
    expect(agreedDiscountLabel({ amount: 20_000 })).toBe("Descuento");
  });

  it("lee el JSON guardado sin confiar en su forma", () => {
    expect(readAgreedDiscount({ total: 1, discount: { amount: 10, percent: 5, label: " Efectivo " } })).toEqual({
      amount: 10,
      percent: 5,
      label: "Efectivo",
    });
    expect(readAgreedDiscount({ discount: { amount: 0 } })).toBeNull();
    expect(readAgreedDiscount({ discount: "10" })).toBeNull();
    expect(readAgreedDiscount(null)).toBeNull();
  });

  it("columnas del presupuesto", () => {
    expect(quoteDiscountInput("10.00", null)).toEqual({ mode: "percent", value: 10 });
    expect(quoteDiscountInput(null, "20000")).toEqual({ mode: "amount", value: 20_000 });
    expect(quoteDiscountInput(null, null)).toBeNull();
  });

  it("atajos: los de la web juntos por %, después los de Andes; sin recargos", () => {
    expect(
      discountPresets({
        adjustments: [
          { name: "Transferencia", value: -5, unit: "percent" },
          { name: "Cripto", value: -5, unit: "percent" },
          { name: "Tarjeta", value: 6, unit: "percent" },
          { name: "Cheque", value: -1000, unit: "fixed" },
        ],
        cashDiscounts: [{ name: "Efectivo", percent: 10 }],
      }),
    ).toEqual([
      { label: "Transferencia o Cripto", percent: 5 },
      { label: "Efectivo", percent: 10 },
    ]);
  });

  it("mismo descuento", () => {
    expect(sameDiscount(null, undefined)).toBe(true);
    expect(sameDiscount({ amount: 10, percent: 5 }, { amount: 10, percent: 5 })).toBe(true);
    expect(sameDiscount({ amount: 10, percent: 5 }, { amount: 10 })).toBe(false);
    expect(sameDiscount({ amount: 10 }, null)).toBe(false);
  });
});
