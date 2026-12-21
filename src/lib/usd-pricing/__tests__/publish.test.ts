import { describe, expect, it } from "vitest";
import {
  buildPublishPlan,
  categoryPercent,
  fxMovedEnough,
  publishedInputs,
  sameInputs,
  vrcSeasonWindow,
  type PublishInput,
} from "../publish";

describe("vrcSeasonWindow", () => {
  // Filas reales que creó el wp-admin de VikRentCar (paso 0 de v267).
  it("coincide con un tramo de varios días (#109, carnaval 05–09/02/2027)", () => {
    expect(vrcSeasonWindow("2027-02-05", "2027-02-09")).toEqual({ from: 3024000, to: 3369600, year: 2027 });
  });

  it("un solo día termina a las 23:59:59 (#119, 01/04/2027)", () => {
    expect(vrcSeasonWindow("2027-04-01", "2027-04-01")).toEqual({ from: 7776000, to: 7862399, year: 2027 });
  });

  it("coincide en invierno (#121, 03–18/07/2027)", () => {
    expect(vrcSeasonWindow("2027-07-03", "2027-07-18")).toEqual({ from: 15811200, to: 17107200, year: 2027 });
  });

  it("cruza el año como el wp-admin (#113, 30/12/2026–03/01/2027)", () => {
    expect(vrcSeasonWindow("2026-12-30", "2027-01-03")).toEqual({ from: 31363200, to: 172800, year: 2026 });
  });

  it("en un año bisiesto resta un día después del 29/02", () => {
    expect(vrcSeasonWindow("2028-03-01", "2028-03-05")).toEqual({ from: 5097600, to: 5443200, year: 2028 });
    expect(vrcSeasonWindow("2028-02-29", "2028-02-29")).toEqual({ from: 5097600, to: 5097600 + 86399, year: 2028 });
    expect(vrcSeasonWindow("2028-01-10", "2028-01-12").from).toBe(9 * 86400);
  });
});

describe("categoryPercent", () => {
  it("da el precio justo en pesos al aplicarlo sobre la baja base", () => {
    for (const [base, target] of [
      [85000, 119000],
      [87000, 123000],
      [102000, 85000],
      [61000, 74000],
    ]) {
      const pct = categoryPercent(base, target);
      expect(Math.round(base * (1 + pct / 100))).toBe(target);
    }
  });
});

function input(over: Partial<PublishInput> = {}): PublishInput {
  return {
    models: [
      { wpCarId: 4, name: "Gol", prices: { lowBase: 50, lowSpecial: 60, highBase: 70, highSpecial: 80 } },
      { wpCarId: 5, name: "Onix", prices: { lowBase: 50, lowSpecial: 60, highBase: 70, highSpecial: 80 } },
      { wpCarId: 7, name: "Hilux", prices: { lowBase: 100, lowSpecial: null, highBase: 140, highSpecial: 160 } },
    ],
    calendar: {
      highMonthsByYear: new Map([[2027, [1, 2]]]),
      specialDays: new Set(["2027-02-06", "2027-02-07", "2027-04-02"]),
    },
    labels: new Map([
      ["2027-02-06", "Carnaval"],
      ["2027-02-07", "Carnaval"],
      ["2027-04-02", "Malvinas"],
    ]),
    rate: 1000,
    webTables: new Map([
      [4, [[1, 40000], [2, 80000], [7, 250000]] as [number, number][]],
      [5, [[1, 40000], [3, 120000]] as [number, number][]],
      [7, [[1, 90000]] as [number, number][]],
    ]),
    tiers: [{ fromDays: 7, percent: 10 }],
    fromKey: "2027-01-01",
    toKey: "2027-12-31",
    ...over,
  };
}

describe("buildPublishPlan", () => {
  it("arma la tabla de cada modelo desde la baja base con la regla de alquiler largo", () => {
    const plan = buildPublishPlan(input());
    expect(plan.cars).toEqual([
      { wpCarId: 4, name: "Gol", rates: [{ days: 1, cost: 50000 }, { days: 2, cost: 100000 }, { days: 7, cost: 315000 }] },
      { wpCarId: 5, name: "Onix", rates: [{ days: 1, cost: 50000 }, { days: 3, cost: 150000 }] },
    ]);
    expect(plan.skipped).toEqual([{ wpCarId: 7, name: "Hilux", reason: "faltan precios en USD" }]);
  });

  it("una temporada por tramo, sin la baja base, compartida entre modelos con el mismo %", () => {
    const plan = buildPublishPlan(input());
    expect(plan.seasons.map((s) => [s.spname, s.from / 86400, s.to / 86400, s.type, s.diffcost, s.idcars])).toEqual([
      ["Andes · Alta base", 0, 35, 1, 40, [4, 5]],
      ["Andes · Alta especial · Carnaval", 36, 37, 1, 60, [4, 5]],
      ["Andes · Alta base", 38, 58, 1, 40, [4, 5]],
      ["Andes · Baja especial · Malvinas", 91, 91 + 86399 / 86400, 1, 20, [4, 5]],
    ]);
    expect(plan.seasons.every((s) => s.year === 2027 && s.val_pcent === 2 && s.roundmode === "PHP_ROUND_HALF_UP")).toBe(true);
  });

  it("si la categoría cuesta menos que la baja base, va como descuento", () => {
    const plan = buildPublishPlan(
      input({
        models: [{ wpCarId: 4, name: "Gol", prices: { lowBase: 50, lowSpecial: 45, highBase: 50, highSpecial: 50 } }],
      }),
    );
    expect(plan.seasons).toHaveLength(1);
    expect(plan.seasons[0]).toMatchObject({ type: 2, diffcost: 10, spname: "Andes · Baja especial · Malvinas" });
  });

  it("nunca cruza el año y deja afuera el modelo sin tabla en la web", () => {
    const plan = buildPublishPlan(
      input({
        calendar: { highMonthsByYear: new Map([[2027, [12]], [2028, [1]]]), specialDays: new Set() },
        labels: new Map(),
        fromKey: "2027-12-30",
        toKey: "2028-01-02",
        webTables: new Map([[4, [[1, 40000]]]]),
        models: [
          { wpCarId: 4, name: "Gol", prices: { lowBase: 50, lowSpecial: 60, highBase: 70, highSpecial: 80 } },
          { wpCarId: 9, name: "Sin tabla", prices: { lowBase: 50, lowSpecial: 60, highBase: 70, highSpecial: 80 } },
        ],
      }),
    );
    expect(plan.seasons.map((s) => s.year)).toEqual([2027, 2028]);
    expect(plan.skipped.map((s) => s.wpCarId)).toEqual([9]);
  });
});

describe("publishedInputs / sameInputs", () => {
  it("compara solo los modelos completos y no depende del orden", () => {
    const models = input().models;
    const a = publishedInputs(models, [{ year: 2027, highMonths: [2, 1] }], [{ key: "2027-02-06", label: "Carnaval" }]);
    const b = publishedInputs([...models].reverse(), [{ year: 2027, highMonths: [1, 2] }], [{ key: "2027-02-06", label: "Carnaval" }]);
    expect(Object.keys(a.prices)).toEqual(["4", "5"]);
    expect(sameInputs(a, b)).toBe(true);
    expect(sameInputs(null, b)).toBe(false);
    // Como vuelve de Postgres (jsonb reordena las claves).
    const reordered = JSON.parse(JSON.stringify({ specialDays: a.specialDays, years: a.years, prices: { 5: a.prices["5"], 4: { highSpecial: 80, lowBase: 50, highBase: 70, lowSpecial: 60 } } }));
    expect(sameInputs(reordered, a)).toBe(true);
    const c = publishedInputs(models, [{ year: 2027, highMonths: [1, 2] }], [{ key: "2027-02-06", label: "Otro" }]);
    expect(sameInputs(a, c)).toBe(false);
  });
});

describe("fxMovedEnough", () => {
  it("republica solo si el dólar se movió más de 2 %", () => {
    expect(fxMovedEnough(1000, 1020)).toBe(false);
    expect(fxMovedEnough(1000, 1021)).toBe(true);
    expect(fxMovedEnough(1000, 979)).toBe(true);
    expect(fxMovedEnough(null, 1500)).toBe(false);
  });
});
