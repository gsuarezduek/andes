import { describe, expect, it } from "vitest";
import {
  adjustmentsIn,
  arsToUsd,
  daysBetweenKeys,
  defaultQuoteCurrency,
  estimateQuoteTotalUsd,
  extrasIn,
  quotePricingCalendar,
  usdDaysSummary,
  usdQuoteTeamNote,
  usdQuoteToArs,
  webAmountIn,
  type QuoteUsdPricing,
} from "../quote";
import type { ModelUsdPrices } from "../core";

const PRICES: ModelUsdPrices = { lowBase: 40, lowSpecial: 55, highBase: 50, highSpecial: 70 };

// 2027: alta en ene, feb, mar, jul, oct, nov y dic; Carnaval el 8 y 9 de febrero.
const PRICING: QuoteUsdPricing = {
  rate: 1700,
  noticeDays: 30,
  todayKey: "2026-12-22",
  pricesByCar: { 7: PRICES },
  highMonthsByYear: { 2027: [1, 2, 3, 7, 10, 11, 12] },
  specialDays: ["2027-02-08", "2027-02-09"],
};
const CALENDAR = quotePricingCalendar(PRICING);

describe("estimateQuoteTotalUsd", () => {
  it("suma el precio de la categoría de cada día", () => {
    // 06/02 al 10/02: 2 días alta base + Carnaval (2 días alta especial).
    const est = estimateQuoteTotalUsd(PRICES, "2027-02-06", { days: 4, extraHours: 0 }, 20, CALENDAR);
    expect(est).toEqual({ total: 50 + 50 + 70 + 70, extraAmount: 0 });
  });

  it("cruza de baja a alta", () => {
    // 29/06 y 30/06 baja base, 01/07 alta base.
    const est = estimateQuoteTotalUsd(PRICES, "2027-06-29", { days: 3, extraHours: 0 }, 20, CALENDAR);
    expect(est?.total).toBe(40 + 40 + 50);
  });

  it("cobra las horas extra al % del día de la devolución", () => {
    // 2 días de baja + 2 horas del 01/07 (alta base, US$ 50) al 20 %: 20.
    const est = estimateQuoteTotalUsd(PRICES, "2027-06-29", { days: 2, extraHours: 2 }, 20, CALENDAR);
    expect(est).toEqual({ total: 40 + 40 + 20, extraAmount: 20 });
  });

  it("sin % de hora extra, el resto se cobra como un día más", () => {
    const est = estimateQuoteTotalUsd(PRICES, "2027-06-29", { days: 2, extraHours: 2 }, null, CALENDAR);
    expect(est).toEqual({ total: 40 + 40 + 50, extraAmount: 0 });
  });

  it("null si falta el precio, el calendario del año o el modelo", () => {
    const partial = { ...PRICES, highSpecial: null };
    expect(estimateQuoteTotalUsd(partial, "2027-02-08", { days: 1, extraHours: 0 }, 20, CALENDAR)).toBeNull();
    expect(estimateQuoteTotalUsd(PRICES, "2028-01-10", { days: 1, extraHours: 0 }, 20, CALENDAR)).toBeNull();
    expect(estimateQuoteTotalUsd(undefined, "2027-02-08", { days: 1, extraHours: 0 }, 20, CALENDAR)).toBeNull();
  });
});

describe("usdDaysSummary", () => {
  it("agrupa por categoría", () => {
    expect(usdDaysSummary(PRICES, "2027-02-06", 4, CALENDAR)).toBe(
      "2 días alta base US$ 50 + 2 días alta especial US$ 70",
    );
    expect(usdDaysSummary(PRICES, "2027-06-30", 1, CALENDAR)).toBe("1 día baja base US$ 40");
  });
});

describe("defaultQuoteCurrency", () => {
  it("dólares si el retiro es en más días que los del aviso", () => {
    expect(daysBetweenKeys("2026-12-22", "2027-01-21")).toBe(30);
    expect(defaultQuoteCurrency("2027-01-21", PRICING, true)).toBe("ars");
    expect(defaultQuoteCurrency("2027-01-22", PRICING, true)).toBe("usd");
  });

  it("pesos sin dólar de precios o sin precio en USD", () => {
    expect(defaultQuoteCurrency("2027-06-01", { ...PRICING, rate: null }, true)).toBe("ars");
    expect(defaultQuoteCurrency("2027-06-01", PRICING, false)).toBe("ars");
  });
});

describe("conversiones", () => {
  it("pesos de la web a dólares", () => {
    expect(arsToUsd(27_500, 1700)).toBe(16);
    expect(arsToUsd(5_000, 1700, 2)).toBe(2.94);
    expect(arsToUsd(5_000, null)).toBeNull();
    expect(webAmountIn(27_500, "ars", 1700)).toBe(27_500);
    expect(webAmountIn(27_500, "usd", 1700)).toBe(16);
    expect(webAmountIn(27_500, "usd", null)).toBe(0);
  });

  it("extras y ajustes por medio de pago", () => {
    const extras = [
      { wpId: 1, name: "Silla de bebé", cost: 5_000, perDay: true, hasMany: true },
      { wpId: 2, name: "Permiso Chile", cost: null, perDay: false, hasMany: false },
    ];
    expect(extrasIn(extras, "ars", 1700)).toBe(extras);
    expect(extrasIn(extras, "usd", 1700).map((e) => e.cost)).toEqual([2.94, null]);
    const adj = [
      { name: "Transferencia", value: -5, unit: "percent" as const },
      { name: "Efectivo", value: -3_400, unit: "fixed" as const },
    ];
    expect(adjustmentsIn(adj, "usd", 1700)).toEqual([adj[0], { ...adj[1], value: -2 }]);
    expect(adjustmentsIn(adj, "usd", null)).toEqual([adj[0]]);
  });

  it("«Pasar a reserva» vuelve a pesos", () => {
    expect(usdQuoteToArs({ listRent: 240, deliveryFee: 16, discountAmount: 10 }, 1705)).toEqual({
      listRent: 409_000, // 409.200 redondeado a $1.000, como la web
      deliveryFee: 27_280,
      discountAmount: 17_050,
    });
    expect(usdQuoteToArs({ listRent: null, deliveryFee: null, discountAmount: null }, 1705)).toEqual({
      listRent: null,
      deliveryFee: null,
      discountAmount: null,
    });
    expect(usdQuoteTeamNote(256, 1705, "22/12/2026")).toBe(
      "Presupuesto acordado en dólares: total US$ 256 (precio de lista, antes del medio de pago). Pasado a pesos con el dólar de precios del 22/12/2026 ($ 1.705).",
    );
  });
});
