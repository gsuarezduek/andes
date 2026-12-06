import { describe, it, expect } from "vitest";
import { formatLongRentalTiers, longRentalTierFor, parseLongRentalTiers } from "@/lib/long-rental-discount";

describe("parseLongRentalTiers", () => {
  it("descarta lo inválido, ordena y deja un solo tramo por cantidad de días", () => {
    expect(
      parseLongRentalTiers([
        { overDays: 15, percent: 15 },
        { overDays: 7, percent: 10 },
        { overDays: 7, percent: 12 },
        { overDays: 0, percent: 5 },
        { overDays: 30, percent: 0 },
        { overDays: 3.5, percent: 5 },
        "basura",
      ]),
    ).toEqual([
      { overDays: 7, percent: 12 },
      { overDays: 15, percent: 15 },
    ]);
    expect(parseLongRentalTiers(null)).toEqual([]);
  });
});

describe("longRentalTierFor", () => {
  const tiers = parseLongRentalTiers([
    { overDays: 7, percent: 10 },
    { overDays: 15, percent: 15 },
  ]);
  it("«más de N días» empieza en N+1", () => {
    expect(longRentalTierFor(7, tiers)).toBeNull();
    expect(longRentalTierFor(8, tiers)?.percent).toBe(10);
    expect(longRentalTierFor(15, tiers)?.percent).toBe(10);
    expect(longRentalTierFor(16, tiers)?.percent).toBe(15);
  });
  it("formatea los tramos para el bot y las plantillas", () => {
    expect(formatLongRentalTiers(tiers)).toBe("10 % más de 7 días, 15 % más de 15 días");
    expect(formatLongRentalTiers([])).toBeNull();
  });
});
