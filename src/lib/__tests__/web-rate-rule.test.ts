import { describe, expect, it } from "vitest";
import { planWebRateRule, restoreTargets, ruleCost } from "@/lib/web-rate-rule";

const tiers = [
  { fromDays: 7, percent: 10 },
  { fromDays: 15, percent: 15 },
  { fromDays: 30, percent: 20 },
];

describe("web-rate-rule (v221)", () => {
  it("precio de 1 día × días − el tramo («desde N días» incluye N)", () => {
    expect(ruleCost(50_000, 6, tiers)).toBe(300_000);
    expect(ruleCost(50_000, 7, tiers)).toBe(315_000);
    expect(ruleCost(50_000, 15, tiers)).toBe(637_500);
    expect(ruleCost(50_000, 30, tiers)).toBe(1_200_000);
    expect(ruleCost(55_555, 7, tiers)).toBe(349_997);
  });

  it("cambia solo los días que la web tiene y que no coinciden, nunca el de 1 día", () => {
    const plans = planWebRateRule(
      [
        { wpCarId: 5, webRates: [[1, 50_000], [2, 100_000], [7, 350_000], [15, 637_500], [30, 1_300_000]] },
        { wpCarId: 8, webRates: [[1, 60_000], [7, 378_000]] }, // ya sigue la regla
        { wpCarId: 9, webRates: [[2, 100_000], [7, 300_000]] }, // sin precio de 1 día
      ],
      tiers,
    );
    expect(plans).toEqual([
      {
        wpCarId: 5,
        base: 50_000,
        changes: [
          { days: 7, oldCost: 350_000, newCost: 315_000 },
          { days: 30, oldCost: 1_300_000, newCost: 1_200_000 },
        ],
      },
    ]);
  });

  it("restaurar vuelve a la foto, menos el precio de 1 día y lo que ya coincide", () => {
    const snapshot = [
      { wpCarId: 5, days: 1, cost: 50_000 },
      { wpCarId: 5, days: 7, cost: 350_000 },
      { wpCarId: 5, days: 10, cost: 450_000 },
      { wpCarId: 8, days: 15, cost: 800_000 },
    ];
    const current = new Map([
      ["5:1", 60_000], // subieron el precio de 1 día a propósito: no se toca
      ["5:7", 378_000],
      ["5:10", 450_000], // ya está como en la foto
      ["8:15", 999_999], // alguien lo editó a mano con la regla prendida
    ]);
    const targets = restoreTargets(snapshot, current);
    expect(targets.get(5)).toEqual([{ days: 7, oldCost: 378_000, newCost: 350_000 }]);
    expect(targets.get(8)).toEqual([{ days: 15, oldCost: 999_999, newCost: 800_000 }]);
  });
});
