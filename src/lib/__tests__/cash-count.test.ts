import { describe, expect, it } from "vitest";
import {
  adjustmentLabel,
  adjustmentTotalsArs,
  cashCountDiff,
  cashCountStatus,
  compactCashCountDiff,
  describeCashCountDiff,
  roundCents,
  shortCountWhen,
  summarizeAdjustments,
  summarizeCashCounts,
} from "@/lib/cash-count";
import { formatMoney } from "@/lib/contract";

describe("arqueo de efectivo", () => {
  it("compara al centavo, sin arrastrar errores de punto flotante", () => {
    expect(roundCents(0.1 + 0.2)).toBe(roundCents(0.3));
    expect(roundCents(100)).not.toBe(roundCents(100.01));
    expect(roundCents(1.234)).toBe(1.23);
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

describe("ajustes de arqueo/conciliación (v157)", () => {
  const d = new Date("2026-12-01T12:00:00Z");

  it("separa pérdidas y sobrantes por moneda, en positivo", () => {
    expect(summarizeAdjustments([{ ars: -10_000, usd: 20 }, { ars: 500, usd: -5 }, { ars: -0.1, usd: 0 }])).toEqual({
      losses: { ars: 10_000.1, usd: 5 },
      gains: { ars: 500, usd: 20 },
    });
  });

  it("resume un período: cuántos coinciden y solo los ajustes vigentes suman", () => {
    const at = new Date("2026-12-01T12:00:00Z");
    const base = { matches: false, adjustedAt: at, adjustmentVoidedAt: null };
    expect(
      summarizeCashCounts([
        { ...base, matches: true, adjustment: { ars: 0, usd: 0 }, adjustedAt: null },
        { ...base, adjustment: { ars: -10_000, usd: 0 } },
        { ...base, adjustment: { ars: 2_000, usd: 0 } },
        { ...base, adjustment: { ars: -99_000, usd: 0 }, adjustmentVoidedAt: at },
        { ...base, adjustment: { ars: 0, usd: 0 }, adjustedAt: null },
      ]),
    ).toEqual({
      count: 5,
      matching: 1,
      withDiff: 4,
      losses: { ars: 10_000, usd: 0 },
      gains: { ars: 2_000, usd: 0 },
    });
  });

  it("pasa a pesos cada moneda con el valor del USD de la fecha y cuenta lo que no se pudo convertir", () => {
    const rate = (amount: number, currency: "ars" | "usd") => (currency === "ars" ? amount : amount * 1000);
    expect(adjustmentTotalsArs([{ at: d, adjustment: { ars: -10_000, usd: 2 } }], rate)).toEqual({
      losses: 10_000,
      gains: 2_000,
      unconverted: 0,
    });
    const noRate = (amount: number, currency: "ars" | "usd") => (currency === "ars" ? amount : null);
    expect(adjustmentTotalsArs([{ at: d, adjustment: { ars: 0, usd: -3 } }], noRate)).toEqual({
      losses: 0,
      gains: 0,
      unconverted: 1,
    });
  });

  it("nombra el ajuste según la cuenta y el signo", () => {
    expect(adjustmentLabel(-1, true)).toBe("Pérdida por arqueo");
    expect(adjustmentLabel(1, false)).toBe("Sobrante por conciliación");
  });

  it("estado: coincide, ajustado, revisado sin ajustar (o anulado) y pendiente", () => {
    const base = { matches: false, reviewedAt: null, adjustedAt: null, adjustmentVoidedAt: null };
    expect(cashCountStatus({ ...base, matches: true })).toBe("ok");
    expect(cashCountStatus({ ...base, reviewedAt: d, adjustedAt: d })).toBe("adjusted");
    expect(cashCountStatus({ ...base, reviewedAt: d, adjustedAt: d, adjustmentVoidedAt: d })).toBe("reviewed");
    expect(cashCountStatus({ ...base, reviewedAt: d })).toBe("reviewed");
    expect(cashCountStatus(base)).toBe("pending");
  });
});
