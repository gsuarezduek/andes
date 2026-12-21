import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { isSeasonActiveOn } from "@/lib/sync/rates";
import { addDaysKey } from "../core";
import { buildPublishPlan, vrcSeasonWindow } from "../publish";

/**
 * Ida y vuelta (v268): lo que escribe Andes (`vrcSeasonWindow`) lo lee Andes
 * (`isSeasonActiveOn`, que copia cómo cobra VikRentCar) exactamente en los
 * días del tramo, también en un año bisiesto.
 */
const at = (key: string) => mendozaWallTimeToUtc(`${key}T12:00`);

function daysOfYear(year: number): string[] {
  const out: string[] = [];
  for (let k = `${year}-01-01`; k <= `${year}-12-31`; k = addDaysKey(k, 1)) out.push(k);
  return out;
}

/** Días del año en que la temporada escrita está vigente, mirando 4 días antes y después del tramo. */
function activeDays(fromKey: string, toKey: string, year: number): string[] {
  const w = vrcSeasonWindow(fromKey, toKey);
  const lo = addDaysKey(fromKey, -4);
  const hi = addDaysKey(toKey, 4);
  return daysOfYear(year).filter((d) => d >= lo && d <= hi && isSeasonActiveOn(w, at(d)));
}

describe("vrcSeasonWindow ↔ isSeasonActiveOn", () => {
  for (const year of [2027, 2028]) {
    it(`cubre exactamente los días del tramo en ${year}`, () => {
      const days = daysOfYear(year);
      const leapMar1 = year === 2028 ? `${year}-03-01` : null;
      let checked = 0;
      // Tramos de 1, 2, 5 y 40 días arrancando cada 3 días del año (y todos alrededor del 29/02).
      const starts = days.filter((d, i) => i % 3 === 0 || (d >= `${year}-02-25` && d <= `${year}-03-05`));
      for (const a of starts) {
        if (a === leapMar1) continue;
        for (const len of [1, 2, 5, 40]) {
          const b = addDaysKey(a, len - 1);
          if (b > `${year}-12-31`) continue;
          const expected = days.filter((d) => d >= a && d <= b);
          expect(activeDays(a, b, year), `${a} → ${b}`).toEqual(expected);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(400);
    });
  }

  it("no deja escribir una temporada que arranca el 1° de marzo de un bisiesto", () => {
    expect(() => vrcSeasonWindow("2028-03-01", "2028-03-05")).toThrow(/1° de marzo/);
    expect(() => vrcSeasonWindow("2027-03-01", "2027-03-05")).not.toThrow();
  });
});

describe("buildPublishPlan en un año bisiesto", () => {
  const base = {
    models: [{ wpCarId: 4, name: "Gol", prices: { lowBase: 50, lowSpecial: 60, highBase: 70, highSpecial: 80 } }],
    rate: 1000,
    webTables: new Map([[4, [[1, 1]] as [number, number][]]]),
    tiers: [],
    fromKey: "2028-01-01",
    toKey: "2028-12-31",
  };

  function priceOn(plan: ReturnType<typeof buildPublishPlan>, key: string): number {
    const pct = plan.seasons
      .filter((s) => isSeasonActiveOn(s, at(key)))
      .reduce((acc, s) => acc * (1 + ((s.type === 2 ? -1 : 1) * s.diffcost) / 100), 1);
    return Math.round(50_000 * pct);
  }

  it("si el 29/02 es fin de semana largo y el 01/03 no, el 01/03 toma el precio más caro", () => {
    const plan = buildPublishPlan({
      ...base,
      calendar: { highMonthsByYear: new Map([[2028, [1, 2, 3]]]), specialDays: new Set(["2028-02-28", "2028-02-29"]) },
      labels: new Map([["2028-02-28", "Carnaval"], ["2028-02-29", "Carnaval"]]),
    });
    expect(priceOn(plan, "2028-02-27")).toBe(70_000);
    expect(priceOn(plan, "2028-02-28")).toBe(80_000);
    expect(priceOn(plan, "2028-02-29")).toBe(80_000);
    expect(priceOn(plan, "2028-03-01")).toBe(80_000);
    expect(priceOn(plan, "2028-03-02")).toBe(70_000);
    expect(priceOn(plan, "2028-04-01")).toBe(50_000);
  });

  it("si el 01/03 es el más caro, el 29/02 toma su precio", () => {
    const plan = buildPublishPlan({
      ...base,
      calendar: { highMonthsByYear: new Map([[2028, [3]]]), specialDays: new Set() },
      labels: new Map(),
    });
    expect(priceOn(plan, "2028-02-28")).toBe(50_000);
    expect(priceOn(plan, "2028-02-29")).toBe(70_000);
    expect(priceOn(plan, "2028-03-01")).toBe(70_000);
    expect(priceOn(plan, "2028-03-31")).toBe(70_000);
    expect(priceOn(plan, "2028-04-01")).toBe(50_000);
  });

  it("todo el resto del año queda en su categoría", () => {
    const plan = buildPublishPlan({
      ...base,
      calendar: {
        highMonthsByYear: new Map([[2028, [1, 2, 3, 7, 10, 11, 12]]]),
        specialDays: new Set(["2028-04-14", "2028-07-08", "2028-12-25"]),
      },
      labels: new Map(),
    });
    expect(priceOn(plan, "2028-04-13")).toBe(50_000);
    expect(priceOn(plan, "2028-04-14")).toBe(60_000);
    expect(priceOn(plan, "2028-07-07")).toBe(70_000);
    expect(priceOn(plan, "2028-07-08")).toBe(80_000);
    expect(priceOn(plan, "2028-12-25")).toBe(80_000);
    expect(priceOn(plan, "2028-12-31")).toBe(70_000);
    expect(priceOn(plan, "2028-08-31")).toBe(50_000);
    expect(priceOn(plan, "2028-10-01")).toBe(70_000);
  });
});
