import { describe, it, expect } from "vitest";
import { normalizeOffsetDays } from "../comparison";

describe("normalizeOffsetDays", () => {
  it("acepta un offset disponible", () => {
    expect(normalizeOffsetDays(30, [0, 30, 60])).toBe(30);
  });

  it("offset no disponible → cae al primero", () => {
    expect(normalizeOffsetDays(45, [0, 30, 60])).toBe(0);
  });

  it("sin offset pedido → cae al primero", () => {
    expect(normalizeOffsetDays(undefined, [0, 30, 60])).toBe(0);
  });

  it("sin offsets configurados → 0", () => {
    expect(normalizeOffsetDays(30, [])).toBe(0);
  });
});

// v136: la Comparación como función pura (la usa también el motor de alertas).
import { buildComparisonRows, sourceAsOf, type ComparisonSource } from "../comparison";

describe("buildComparisonRows / sourceAsOf", () => {
  const d = (s: string) => new Date(s);
  const price = (id: string, daily: number, quotedAt: string, pickup = "2027-01-01") => ({
    id,
    dailyPrice: daily,
    currency: "ars" as const,
    quotedAt: d(quotedAt),
    createdByName: "Bot",
    note: null,
    pickupDate: d(`${pickup}T00:00:00Z`),
    returnDate: d("2027-01-04T00:00:00Z"),
    totalPrice: daily * 3,
    days: 3,
    quoteUrl: null,
    availability: "available" as const,
    quotedModel: null,
    location: null,
  });
  const src: ComparisonSource = {
    competitors: [
      { id: "hertz", name: "Hertz", adapterKey: "manual" },
      { id: "europcar", name: "Europcar", adapterKey: "manual" },
    ],
    categories: [{ id: "eco", label: "Económicos" }],
    ourVehicles: [{ competitorCategoryId: "eco", dailyRate: 90 }],
    manualCars: [
      {
        competitorId: "hertz",
        label: "Cronos",
        categoryId: "eco",
        prices: [price("p2", 130, "2026-12-07T12:00:00Z"), price("p1", 100, "2026-11-30T12:00:00Z")],
      },
    ],
    stockouts: [
      {
        id: "s1",
        competitorId: "europcar",
        categoryId: "eco",
        pickupDate: d("2027-01-01T00:00:00Z"),
        returnDate: d("2027-01-04T00:00:00Z"),
        days: 3,
        carLabel: null,
        note: null,
        location: null,
        quoteUrl: null,
        quotedAt: d("2026-12-07T12:00:00Z"),
        createdByName: "Bot",
      },
    ],
  };
  const opts = { offsetDays: 30, toleranceDays: 7, staleDays: 7 };

  it("hoy: el precio más reciente de la ventana y el sin disponibilidad (fuera del %)", () => {
    const { rows, competitorsWithData } = buildComparisonRows(src, { ...opts, now: d("2026-12-07T15:00:00Z") });
    expect(rows[0].cells.hertz.price).toBe(130);
    expect(rows[0].cells.europcar).toMatchObject({ availability: "unavailable", price: null });
    expect(rows[0].ourPrice).toBe(90);
    expect(Math.round(rows[0].deltaPercent as number)).toBe(-31);
    expect([...competitorsWithData].sort()).toEqual(["europcar", "hertz"]);
  });
  it("como estaba hace una semana: sin lo cotizado después", () => {
    const weekAgo = d("2026-12-01T15:00:00Z");
    const { rows } = buildComparisonRows(sourceAsOf(src, weekAgo), { ...opts, now: weekAgo });
    expect(rows[0].cells.hertz.price).toBe(100);
    expect(rows[0].cells.europcar).toBeUndefined();
  });
});
