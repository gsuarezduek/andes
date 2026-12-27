import { describe, expect, it } from "vitest";
import type { ModelUsdPrices } from "../core";
import { vehiclePricesView, type VehiclePricesInput } from "../vehicle-prices";

const PRICES: ModelUsdPrices = { lowBase: 40, lowSpecial: 50, highBase: 50, highSpecial: 70 };
const EMPTY: ModelUsdPrices = { lowBase: null, lowSpecial: null, highBase: null, highSpecial: null };

const input = (over: Partial<VehiclePricesInput> = {}): VehiclePricesInput => ({
  wpCarId: 5,
  todayKey: "2027-01-12",
  today: 75_000,
  loaded: PRICES,
  calendarChanged: false,
  currentRate: 1600,
  publish: {
    enabled: true,
    status: "ok",
    rate: 1500,
    inputs: { prices: { "5": PRICES }, years: { "2027": [1, 2, 3] }, specialDays: {} },
  },
  ...over,
});

describe("vehiclePricesView (v292)", () => {
  it("publicado: categoría y dólares de hoy, en pesos con el dólar publicado", () => {
    const v = vehiclePricesView(input());
    expect(v).toMatchObject({ today: 75_000, todayCategory: "highBase", todayUsd: 50, rate: 1500, notice: null });
    expect(v.prices.find((p) => p.category === "highSpecial")).toEqual({ category: "highSpecial", usd: 70, ars: 105_000 });
  });

  it("con cambios sin publicar muestra lo publicado y avisa", () => {
    const v = vehiclePricesView(input({ loaded: { ...PRICES, highBase: 60 } }));
    expect(v.prices.find((p) => p.category === "highBase")?.usd).toBe(50);
    expect(v.notice).toBe("changed");
    expect(vehiclePricesView(input({ calendarChanged: true })).notice).toBe("changed");
  });

  it("si la web cobra otra cosa no dice que hoy es esa categoría", () => {
    expect(vehiclePricesView(input({ today: 80_000 }))).toMatchObject({ today: 80_000, todayCategory: null, todayUsd: null });
  });

  it("una publicación sin terminar o con error se avisa", () => {
    const base = input().publish!;
    for (const status of ["pending", "error", "restoring", "restore-error"] as const) {
      expect(vehiclePricesView(input({ publish: { ...base, status } })).notice).toBe("unfinished");
    }
  });

  it("sin publicar: los cargados con el dólar de hoy; incompletos o sin cargar, su aviso", () => {
    expect(vehiclePricesView(input({ publish: null }))).toMatchObject({ rate: 1600, todayCategory: null, notice: "notPublished" });
    expect(vehiclePricesView(input({ publish: null, loaded: { ...PRICES, lowBase: null } })).notice).toBe("incomplete");
    expect(vehiclePricesView(input({ publish: null, loaded: EMPTY })).notice).toBe("none");
    expect(vehiclePricesView(input({ publish: null, loaded: null })).notice).toBe("none");
    expect(vehiclePricesView(input({ publish: { ...input().publish!, enabled: false } })).notice).toBe("notPublished");
  });
});
