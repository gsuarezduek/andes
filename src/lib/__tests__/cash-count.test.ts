import { describe, expect, it } from "vitest";
import { cashCountDiff, compactCashCountDiff, describeCashCountDiff, roundTotals, sameTotals, shortCountWhen } from "@/lib/cash-count";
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
    expect(compactCashCountDiff({ ars: -12_000, usd: 20 })).toBe(
      `−${formatMoney(12_000, "ars")} · +${formatMoney(20, "usd")}`,
    );
  });

  it("fecha corta en hora de Mendoza: hoy, ayer o día/mes", () => {
    const now = new Date("2026-12-01T17:00:00Z"); // 14:00 en Mendoza
    expect(shortCountWhen(new Date("2026-12-01T12:03:00Z"), now)).toBe("hoy 09:03");
    // 00:30 UTC del 1/12 todavía es el 30/11 en Mendoza (UTC−3): "ayer".
    expect(shortCountWhen(new Date("2026-12-01T00:30:00Z"), now)).toBe("ayer 21:30");
    expect(shortCountWhen(new Date("2026-11-28T21:15:00Z"), now)).toBe("28/11 18:15");
  });
});
