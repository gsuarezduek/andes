import { describe, expect, it } from "vitest";
import { CASH_COUNT_FRESHNESS, RECONCILIATION_FRESHNESS, checkAgeText, checkFreshness } from "@/lib/check-freshness";

const now = new Date("2026-12-11T18:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000);

describe("checkFreshness — arqueo (6 h / 24 h)", () => {
  it("verde hasta las 6 h", () => {
    expect(checkFreshness(hoursAgo(0), now, CASH_COUNT_FRESHNESS)).toBe("fresh");
    expect(checkFreshness(hoursAgo(5.99), now, CASH_COUNT_FRESHNESS)).toBe("fresh");
  });
  it("naranja entre 6 y 24 h", () => {
    expect(checkFreshness(hoursAgo(6), now, CASH_COUNT_FRESHNESS)).toBe("due");
    expect(checkFreshness(hoursAgo(23.9), now, CASH_COUNT_FRESHNESS)).toBe("due");
  });
  it("rojo desde las 24 h o si nunca se hizo", () => {
    expect(checkFreshness(hoursAgo(24), now, CASH_COUNT_FRESHNESS)).toBe("overdue");
    expect(checkFreshness(null, now, CASH_COUNT_FRESHNESS)).toBe("overdue");
  });
});

describe("checkFreshness — conciliación (3 días / 7 días)", () => {
  it("verde hasta 72 h, naranja hasta 7 días, rojo después", () => {
    expect(checkFreshness(hoursAgo(71), now, RECONCILIATION_FRESHNESS)).toBe("fresh");
    expect(checkFreshness(hoursAgo(72), now, RECONCILIATION_FRESHNESS)).toBe("due");
    expect(checkFreshness(hoursAgo(167), now, RECONCILIATION_FRESHNESS)).toBe("due");
    expect(checkFreshness(hoursAgo(168), now, RECONCILIATION_FRESHNESS)).toBe("overdue");
  });
});

describe("checkAgeText", () => {
  it("minutos, horas y días", () => {
    expect(checkAgeText(hoursAgo(0), now)).toBe("recién");
    expect(checkAgeText(hoursAgo(0.5), now)).toBe("hace 30 min");
    expect(checkAgeText(hoursAgo(3), now)).toBe("hace 3 h");
    expect(checkAgeText(hoursAgo(47), now)).toBe("hace 47 h");
    expect(checkAgeText(hoursAgo(72), now)).toBe("hace 3 días");
  });
  it("una fecha apenas en el futuro (reloj del celular) no da negativo", () => {
    expect(checkAgeText(new Date(now.getTime() + 30_000), now)).toBe("recién");
  });
});
