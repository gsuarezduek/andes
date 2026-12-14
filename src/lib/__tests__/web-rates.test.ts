import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import {
  FALLBACK_DAYS,
  baseDayRate,
  dayPrice,
  rateRows,
  seasonPercentFor,
  webTotal,
  type RateModel,
  type RatesInput,
} from "@/lib/web-rates";

const day = (key: string) => mendozaWallTimeToUtc(`${key}T00:00`);
/** Segundos dentro del año de VikRentCar para un día de 2027 (no bisiesto). */
const sec = (key: string) => {
  const d = day(key);
  const jan1 = day(`${key.slice(0, 4)}-01-01`);
  return Math.round((d.getTime() - jan1.getTime()) / 86_400_000) * 86_400;
};

const model = (over: Partial<RateModel> = {}): RateModel => ({
  wpCarId: 5,
  name: "Fiat Cronos",
  units: 2,
  isTruck: false,
  dailyRate: 70_000,
  webRates: [],
  ...over,
});

const input = (over: Partial<RatesInput> = {}): RatesInput => ({
  seasonRows: [],
  longRentalTiers: [{ fromDays: 8, percent: 10 }],
  now: day("2027-03-01"),
  ...over,
});

// +20 % del 11 al 20 de marzo, solo para el modelo 5.
const march = [{ fromSeconds: sec("2027-03-11"), toSeconds: sec("2027-03-20"), year: null, diffPercent: 20, carIds: [5] }];

describe("web-rates (v220)", () => {
  it("el total de la web sale de la tabla de N días", () => {
    const m = model({ webRates: [[1, 70_000], [7, 420_000]] });
    expect(webTotal(m, day("2027-04-01"), 7, input())).toBe(420_000);
    expect(webTotal(m, day("2027-04-01"), 3, input())).toBeNull();
  });

  it("la temporada se suma día por día sobre el precio por día de esa tabla", () => {
    const m = model({ webRates: [[3, 150_000]] });
    // 10/3 sin temporada, 11 y 12 con +20 %: 50.000 + 60.000 + 60.000.
    expect(webTotal(m, day("2027-03-10"), 3, input({ seasonRows: march }))).toBe(170_000);
  });

  it("una temporada de otro modelo no cambia el precio", () => {
    const m = model({ wpCarId: 8, webRates: [[1, 90_000]] });
    expect(dayPrice(m, day("2027-03-12"), input({ seasonRows: march }))).toBe(90_000);
    expect(seasonPercentFor(m, day("2027-03-12"), input({ seasonRows: march }))).toBeNull();
  });

  it("precio de 1 día: con la tabla de la web, o la tarifa de la ficha sin la temporada de hoy", () => {
    expect(baseDayRate(model({ webRates: [[1, 65_000]] }), input())).toBe(65_000);
    // Hoy (12/3) en temporada: la ficha dice 84.000 = 70.000 × 1,2.
    const inSeason = input({ seasonRows: march, now: day("2027-03-12") });
    expect(baseDayRate(model({ dailyRate: 84_000 }), inSeason)).toBeCloseTo(70_000);
    expect(dayPrice(model({ dailyRate: 84_000 }), day("2027-04-01"), inSeason)).toBe(70_000);
    expect(seasonPercentFor(model(), day("2027-03-12"), inSeason)).toBe(20);
    expect(baseDayRate(model({ dailyRate: null }), input())).toBeNull();
  });

  it("sin la tabla de la web muestra lo que cotiza Andes", () => {
    const rows = rateRows(model(), day("2027-04-01"), input());
    expect(rows.map((r) => r.days)).toEqual(FALLBACK_DAYS);
    const ten = rateRows(model({ webRates: [] }), day("2027-04-01"), input()).find((r) => r.days === 10)!;
    expect(ten.web).toBeNull();
    // 10 días × 70.000 − 10 % por alquiler largo.
    expect(ten.total).toBe(630_000);
    expect(ten.differs).toBe(false);
  });

  it("marca cuando Andes cotiza distinto que la web", () => {
    const m = model({ webRates: [[1, 70_000], [7, 420_000], [10, 630_000]] });
    const rows = rateRows(m, day("2027-04-01"), input());
    expect(rows.map((r) => r.days)).toEqual([1, 7, 10]);
    expect(rows[0]).toMatchObject({ web: 70_000, andes: 70_000, differs: false });
    // 7 días: la web 420.000; Andes 490.000 (sin descuento: el tramo es desde 8 días).
    expect(rows[1]).toMatchObject({ web: 420_000, andes: 490_000, perDay: 60_000, differs: true });
    expect(rows[2]).toMatchObject({ web: 630_000, andes: 630_000, differs: false });
  });
});
