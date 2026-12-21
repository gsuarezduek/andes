import { describe, expect, it } from "vitest";
import {
  DEFAULT_HIGH_MONTHS,
  addMonthsKey,
  categoryForDay,
  coverageWarnings,
  dayPriceArs,
  daysInRange,
  groupSpecialRuns,
  parseFxRate,
  parseUsdPrice,
  priceWarnings,
  roundArs,
  usdToArs,
  type ModelUsdPrices,
  type PricingCalendar,
} from "../core";

const calendar: PricingCalendar = {
  highMonthsByYear: new Map([
    [2026, DEFAULT_HIGH_MONTHS],
    [2027, DEFAULT_HIGH_MONTHS],
  ]),
  specialDays: new Set(["2027-02-08", "2027-04-02", "2027-12-31"]),
};

const prices: ModelUsdPrices = { highBase: 70, highSpecial: 80, lowBase: 50, lowSpecial: 60 };

describe("categoryForDay", () => {
  it("usa el mes para alta/baja y el fin de semana largo para especial", () => {
    expect(categoryForDay("2027-01-15", calendar)).toBe("highBase");
    expect(categoryForDay("2027-02-08", calendar)).toBe("highSpecial");
    expect(categoryForDay("2027-05-10", calendar)).toBe("lowBase");
    expect(categoryForDay("2027-04-02", calendar)).toBe("lowSpecial");
    expect(categoryForDay("2027-07-20", calendar)).toBe("highBase");
    expect(categoryForDay("2027-08-20", calendar)).toBe("lowBase");
  });

  it("un año sin calendario no tiene categoría", () => {
    expect(categoryForDay("2028-01-01", calendar)).toBeNull();
  });
});

describe("pesos", () => {
  it("redondea a $1.000", () => {
    expect(roundArs(85_250)).toBe(85_000);
    expect(roundArs(85_500)).toBe(86_000);
    expect(roundArs(119_350)).toBe(119_000);
  });

  it("pasa dólares a pesos con el dólar de precios", () => {
    expect(usdToArs(70, 1705)).toBe(119_000);
    expect(usdToArs(null, 1705)).toBeNull();
    expect(usdToArs(70, null)).toBeNull();
    expect(usdToArs(70, 0)).toBeNull();
  });

  it("precio de un día según su categoría", () => {
    expect(dayPriceArs(prices, "2027-02-08", calendar, 1705)).toEqual({ category: "highSpecial", usd: 80, ars: 136_000 });
    expect(dayPriceArs(prices, "2027-05-10", calendar, 1705)).toEqual({ category: "lowBase", usd: 50, ars: 85_000 });
    expect(dayPriceArs(prices, "2028-05-10", calendar, 1705)).toEqual({ category: null, usd: null, ars: null });
  });
});

describe("validaciones", () => {
  it("precios en dólares enteros", () => {
    expect(parseUsdPrice("")).toEqual({ value: null });
    expect(parseUsdPrice(" 70 ")).toEqual({ value: 70 });
    expect(parseUsdPrice("US$ 55")).toEqual({ value: 55 });
    expect(parseUsdPrice("70,5")).toHaveProperty("error");
    expect(parseUsdPrice("0")).toHaveProperty("error");
    expect(parseUsdPrice("100000")).toHaveProperty("error");
  });

  it("dólar a mano con punto de miles o coma decimal", () => {
    expect(parseFxRate("1.705")).toEqual({ value: 1705 });
    expect(parseFxRate("$ 1705,50")).toEqual({ value: 1705.5 });
    expect(parseFxRate("abc")).toHaveProperty("error");
    expect(parseFxRate("0")).toHaveProperty("error");
  });

  it("avisa precios incompletos o al revés", () => {
    expect(priceWarnings(prices)).toEqual([]);
    expect(priceWarnings({ highBase: 40, highSpecial: 35, lowBase: 50, lowSpecial: null })).toEqual([
      "Falta baja especial",
      "Alta base más barata que baja base",
      "Alta especial más barata que alta base",
    ]);
    expect(priceWarnings({ highBase: null, highSpecial: null, lowBase: null, lowSpecial: null })).toEqual([]);
  });
});

describe("fechas", () => {
  it("suma meses sin pasarse del fin de mes", () => {
    expect(addMonthsKey("2026-12-21", 12)).toBe("2027-12-21");
    expect(addMonthsKey("2027-01-31", 1)).toBe("2027-02-28");
  });

  it("días de un rango, ambos incluidos y cruzando el año", () => {
    expect(daysInRange("2027-12-30", "2028-01-02")).toEqual(["2027-12-30", "2027-12-31", "2028-01-01", "2028-01-02"]);
    expect(daysInRange("2027-01-02", "2027-01-01")).toEqual([]);
  });

  it("agrupa los días seguidos con el mismo nombre", () => {
    const runs = groupSpecialRuns([
      { key: "2027-02-06", label: "Carnaval" },
      { key: "2027-02-05", label: "Carnaval" },
      { key: "2027-02-07", label: "Carnaval" },
      { key: "2027-02-08", label: "Otro" },
      { key: "2027-03-04", label: null },
    ]);
    expect(runs).toEqual([
      { from: "2027-02-05", to: "2027-02-07", label: "Carnaval", days: 3 },
      { from: "2027-02-08", to: "2027-02-08", label: "Otro", days: 1 },
      { from: "2027-03-04", to: "2027-03-04", label: null, days: 1 },
    ]);
  });
});

describe("coverageWarnings", () => {
  const model = { name: "Kwid", prices };

  it("nada que avisar con los años y los precios cargados", () => {
    expect(coverageWarnings("2026-12-21", calendar, [model])).toEqual([]);
  });

  it("avisa un año siguiente sin fines de semana largos", () => {
    const empty2027: PricingCalendar = { ...calendar, specialDays: new Set() };
    expect(coverageWarnings("2026-12-21", empty2027, [model])).toEqual([{ kind: "noSpecialDays", year: 2027 }]);
  });

  it("avisa el año siguiente sin calendario cuando la web ya lo vende", () => {
    const warnings = coverageWarnings("2027-03-01", calendar, [model]);
    expect(warnings).toContainEqual({ kind: "missingYear", year: 2028 });
  });

  it("avisa los modelos sin los cuatro precios", () => {
    const warnings = coverageWarnings("2027-01-10", calendar, [
      model,
      { name: "Cronos", prices: { ...prices, lowSpecial: null } },
    ]);
    expect(warnings).toContainEqual({ kind: "missingPrices", models: ["Cronos"] });
  });
});
