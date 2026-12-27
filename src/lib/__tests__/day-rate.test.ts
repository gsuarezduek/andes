import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { currentDayRate, sortByDayRate, type DayRates } from "@/lib/day-rate";
import { estimateRent } from "@/lib/rental-price";
import { buildPublishPlan } from "@/lib/usd-pricing/publish";
import type { ModelUsdPrices } from "@/lib/usd-pricing/core";

const at = (s: string) => mendozaWallTimeToUtc(s);
const HIGH = [1, 2, 3, 7, 10, 11, 12];

/** Lo que Andes tiene copiado de la web después de publicar esos precios con el dólar a $1.500. */
function published(prices: ModelUsdPrices): DayRates {
  const plan = buildPublishPlan({
    models: [{ wpCarId: 5, name: "Cronos", prices }],
    calendar: {
      highMonthsByYear: new Map([[2027, HIGH]]),
      specialDays: new Set(["2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09"]),
    },
    labels: new Map(),
    rate: 1500,
    webTables: new Map([[5, [[1, 1]]]]),
    tiers: [],
    fromKey: "2027-01-01",
    toKey: "2027-12-31",
  });
  return {
    baseByCar: new Map([[5, plan.cars[0].rates[0].cost]]),
    seasonRows: plan.seasons.map((s) => ({
      fromSeconds: s.from,
      toSeconds: s.to,
      year: s.year,
      diffPercent: s.type === 2 ? -s.diffcost : s.diffcost,
      carIds: s.idcars,
    })),
  };
}

const PRICES: ModelUsdPrices = { lowBase: 40, lowSpecial: 50, highBase: 50, highSpecial: 70 };
/** `dailyRate` guardada por el sync: vieja a propósito, no tiene que influir. */
const car = { wpCarId: 5, dailyRate: 75_000 };

function rent(rates: DayRates, now: Date, start: string, end: string): number | undefined {
  return estimateRent({
    dailyRate: currentDayRate(car, rates, now),
    wpCarId: 5,
    seasonRows: rates.seasonRows,
    startAt: at(start),
    endAt: at(end),
    now,
    extraHourPercent: null,
    longRentalTiers: [],
  })?.rent;
}

describe("currentDayRate (v292)", () => {
  it("es el precio publicado de la categoría de cada día", () => {
    const rates = published(PRICES);
    expect(currentDayRate(car, rates, at("2027-01-12T10:00"))).toBe(75_000);
    expect(currentDayRate(car, rates, at("2027-02-08T10:00"))).toBe(105_000);
    expect(currentDayRate(car, rates, at("2027-04-12T10:00"))).toBe(60_000);
  });

  it("recién publicado (sin esperar al sync) cotiza bien todas las fechas", () => {
    const rates = published({ ...PRICES, highBase: 60 });
    const now = at("2027-01-12T10:00");
    expect(rent(rates, now, "2027-04-12T10:00", "2027-04-15T10:00")).toBe(180_000);
    expect(rent(rates, now, "2027-01-20T10:00", "2027-01-23T10:00")).toBe(270_000);
  });

  it("a la medianoche en que cambia la temporada, el mismo alquiler sale lo mismo", () => {
    const rates = published(PRICES);
    const before = rent(rates, at("2027-02-09T23:55"), "2027-03-10T10:00", "2027-03-13T10:00");
    const after = rent(rates, at("2027-02-10T00:05"), "2027-03-10T10:00", "2027-03-13T10:00");
    expect(before).toBe(225_000);
    expect(after).toBe(225_000);
  });

  it("sin tabla en la web usa la tarifa guardada (auto de tercero); sin nada, null", () => {
    const rates = published(PRICES);
    const now = at("2027-02-08T10:00");
    expect(currentDayRate({ wpCarId: null, dailyRate: { toString: () => "45000.50" } }, rates, now)).toBe(45_000.5);
    expect(currentDayRate({ wpCarId: 9, dailyRate: 30_000 }, rates, now)).toBe(30_000);
    expect(currentDayRate({ wpCarId: null, dailyRate: null }, rates, now)).toBeNull();
  });
});

describe("sortByDayRate", () => {
  it("ordena por precio con los sin tarifa al final, en los dos sentidos", () => {
    const rows = [{ dayRate: null }, { dayRate: 2 }, { dayRate: 3 }, { dayRate: 1 }];
    expect(sortByDayRate(rows, "asc").map((r) => r.dayRate)).toEqual([1, 2, 3, null]);
    expect(sortByDayRate(rows, "desc").map((r) => r.dayRate)).toEqual([3, 2, 1, null]);
  });
});
