import { describe, expect, it } from "vitest";
import { cashCountDiff, describeCashCountDiff, roundTotals, sameTotals } from "@/lib/cash-count";
import { formatMoney } from "@/lib/contract";

describe("arqueo de efectivo", () => {
  it("compara al centavo, sin arrastrar errores de punto flotante", () => {
    expect(sameTotals({ ars: 0.1 + 0.2, usd: 5 }, { ars: 0.3, usd: 5 })).toBe(true);
    expect(sameTotals({ ars: 100, usd: 5 }, { ars: 100, usd: 5.01 })).toBe(false);
    expect(roundTotals({ ars: 10.005, usd: 1.234 })).toEqual({ ars: 10.01, usd: 1.23 });
  });

  it("la diferencia es contado − esperado, por moneda (nunca se mezclan)", () => {
    expect(cashCountDiff({ ars: 245_300, usd: 1_200 }, { ars: 233_300, usd: 1_220 })).toEqual({ ars: -12_000, usd: 20 });
  });

  it("describe solo las monedas con diferencia", () => {
    expect(describeCashCountDiff({ ars: -12_000, usd: 0 })).toBe(`Faltan ${formatMoney(12_000, "ars")}`);
    expect(describeCashCountDiff({ ars: -12_000, usd: 20 })).toBe(
      `Faltan ${formatMoney(12_000, "ars")} · Sobran ${formatMoney(20, "usd")}`,
    );
    expect(describeCashCountDiff({ ars: 0, usd: 0 })).toBe("");
  });
});
