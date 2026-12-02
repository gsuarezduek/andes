import { describe, it, expect } from "vitest";
import { fleetOccupancy, rateForDays, seasonMultiplier, windowDayKeys, type SeasonRow } from "../fleet";

const d = (s: string) => new Date(s);

describe("rateForDays", () => {
  const jan: SeasonRow = { fromSeconds: 0, toSeconds: 9 * 86400, year: null, diffPercent: 20, carIds: [5] };
  it("des-aplica la temporada de hoy y aplica la de cada día", () => {
    // Hoy (5 de enero) con +20%: dailyRate 120.000 → base 100.000. Del 9 al 12/1: 2 días con +20%, 1 sin.
    const now = d("2027-01-05T15:00:00Z");
    expect(seasonMultiplier([jan], 5, now)).toBeCloseTo(1.2);
    expect(rateForDays({ dailyRate: 120000, wpCarId: 5 }, [jan], windowDayKeys("2027-01-09", 3), now)).toBe(
      Math.round((120000 + 120000 + 100000) / 3),
    );
  });
  it("la temporada de otro modelo no cuenta; sin tarifa, null", () => {
    const now = d("2026-12-02T15:00:00Z");
    expect(rateForDays({ dailyRate: 80000, wpCarId: 7 }, [jan], ["2027-01-02"], now)).toBe(80000);
    expect(rateForDays({ dailyRate: null, wpCarId: 5 }, [jan], ["2027-01-02"], now)).toBeNull();
  });
});

describe("fleetOccupancy", () => {
  const now = d("2026-12-02T15:00:00Z");
  const rentals = [
    { vehicleId: "a", startAt: d("2027-01-03T12:00:00Z"), endAt: d("2027-01-08T12:00:00Z") }, // se superpone
    { vehicleId: "b", startAt: d("2026-12-20T12:00:00Z"), endAt: d("2027-01-01T02:00:00Z") }, // termina 31/12 23:00 Mendoza
    { vehicleId: "z", startAt: d("2027-01-02T12:00:00Z"), endAt: d("2027-01-03T12:00:00Z") }, // otro grupo
  ];
  it("ocupados = con una reserva que toca del retiro a la devolución", () => {
    expect(fleetOccupancy(["a", "b", "c"], rentals, { targetKey: "2027-01-01", days: 3, now })).toEqual({
      total: 3,
      free: 2,
      pct: 33,
      fromKey: "2027-01-01",
      toKey: "2027-01-04",
    });
  });
  it("sin autos en la categoría no inventa un %", () => {
    expect(fleetOccupancy([], rentals, { targetKey: "2027-01-01", days: 3, now })).toBeNull();
  });
  it("Hoy cuenta desde ahora: una devolución de esta mañana ya no ocupa", () => {
    const today = [{ vehicleId: "a", startAt: d("2026-11-28T12:00:00Z"), endAt: d("2026-12-02T13:00:00Z") }];
    expect(fleetOccupancy(["a"], today, { targetKey: "2026-12-02", days: 3, now })?.free).toBe(1);
  });
});
