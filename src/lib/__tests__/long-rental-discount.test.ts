import { describe, it, expect } from "vitest";
import { formatLongRentalTiers, longRentalLabel, longRentalTierFor, parseLongRentalTiers } from "@/lib/long-rental-discount";

describe("parseLongRentalTiers", () => {
  it("descarta lo inválido, ordena y deja un solo tramo por cantidad de días", () => {
    expect(
      parseLongRentalTiers([
        { fromDays: 15, percent: 15 },
        { fromDays: 7, percent: 10 },
        { fromDays: 7, percent: 12 },
        { fromDays: 1, percent: 5 },
        { fromDays: 30, percent: 0 },
        { fromDays: 3.5, percent: 5 },
        "basura",
      ]),
    ).toEqual([
      { fromDays: 7, percent: 12 },
      { fromDays: 15, percent: 15 },
    ]);
    expect(parseLongRentalTiers(null)).toEqual([]);
  });

  it("lee el formato anterior a v221 («más de N» = desde N+1)", () => {
    expect(parseLongRentalTiers([{ overDays: 7, percent: 10 }, { overDays: 15, percent: 15 }])).toEqual([
      { fromDays: 8, percent: 10 },
      { fromDays: 16, percent: 15 },
    ]);
  });
});

describe("longRentalTierFor (v221: «desde N días» incluye N)", () => {
  const tiers = parseLongRentalTiers([
    { fromDays: 7, percent: 10 },
    { fromDays: 15, percent: 15 },
    { fromDays: 30, percent: 20 },
  ]);
  it("7 días ya tiene el 10 %, 15 el 15 % y 30 el 20 %", () => {
    expect(longRentalTierFor(6, tiers)).toBeNull();
    expect(longRentalTierFor(7, tiers)?.percent).toBe(10);
    expect(longRentalTierFor(14, tiers)?.percent).toBe(10);
    expect(longRentalTierFor(15, tiers)?.percent).toBe(15);
    expect(longRentalTierFor(29, tiers)?.percent).toBe(15);
    expect(longRentalTierFor(30, tiers)?.percent).toBe(20);
    expect(longRentalTierFor(90, tiers)?.percent).toBe(20);
  });
  it("formatea los tramos para el bot y las plantillas", () => {
    expect(formatLongRentalTiers(tiers)).toBe("10 % desde 7 días, 15 % desde 15 días, 20 % desde 30 días");
    expect(longRentalLabel(tiers[0])).toBe("Descuento por alquiler largo (desde 7 días): −10 %");
    expect(formatLongRentalTiers([])).toBeNull();
  });
});
