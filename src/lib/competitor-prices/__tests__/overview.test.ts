import { describe, it, expect } from "vitest";
import { buildTrend, competitionAverage, heatCell, heatTone } from "../overview";
import { buildComparisonRows, type ComparisonSource } from "../comparison";

describe("heatTone", () => {
  it("sin dato no se pinta (nunca como 0%)", () => {
    expect(heatTone(null, 15)).toBe("empty");
    expect(heatTone(0, 15)).toBe("even");
  });
  it("verde = más baratos, rojo = más caros; fuerte desde el umbral", () => {
    expect(heatTone(-4.9, 15)).toBe("even");
    expect(heatTone(-10, 15)).toBe("cheaper");
    expect(heatTone(-15, 15)).toBe("cheaper-strong");
    expect(heatTone(8, 15)).toBe("pricier");
    expect(heatTone(16, 15)).toBe("pricier-strong");
  });
});

const d = (s: string) => new Date(s);
const price = (id: string, daily: number, quotedAt: string, pickup: string, currency: "ars" | "usd" = "ars") => ({
  id,
  dailyPrice: daily,
  currency,
  quotedAt: d(quotedAt),
  createdByName: "Bot",
  note: null,
  pickupDate: d(`${pickup}T00:00:00Z`),
  returnDate: null,
  totalPrice: null,
  days: 3,
  quoteUrl: null,
  availability: "available" as const,
  quotedModel: null,
  location: null,
});

function source(prices: ReturnType<typeof price>[], extra: Partial<ComparisonSource> = {}): ComparisonSource {
  return {
    competitors: [
      { id: "hertz", name: "Hertz", adapterKey: "manual" },
      { id: "avis", name: "Avis", adapterKey: "manual" },
    ],
    categories: [{ id: "suv", label: "SUV" }],
    fleet: [{ id: "v1", competitorCategoryId: "suv", dailyRate: 150000, wpCarId: null }],
    rentals: [],
    seasonRates: [],
    manualCars: [
      { competitorId: "hertz", label: "Corolla Cross", categoryId: "suv", prices: prices.filter((p) => p.id.startsWith("h")) },
      { competitorId: "avis", label: "Kicks", categoryId: "suv", prices: prices.filter((p) => p.id.startsWith("a")) },
    ],
    stockouts: [],
    ...extra,
  };
}

describe("buildTrend", () => {
  const now = d("2026-12-07T15:00:00Z"); // lunes
  const opts = { now, weeks: 4, offsets: [30], toleranceDays: 7, staleDays: 7, rentalDays: 3 };

  it("SUV con cargas en dos semanas → al menos dos puntos, con lo que mostraba la tabla cada semana", () => {
    const src = source([
      price("h1", 200000, "2026-11-30T12:00:00Z", "2026-12-30"),
      price("a1", 220000, "2026-11-30T12:00:00Z", "2026-12-30"),
      price("h2", 240000, "2026-12-07T12:00:00Z", "2027-01-06"),
      price("a2", 260000, "2026-12-07T12:00:00Z", "2027-01-06"),
    ]);
    const { dates, trend } = buildTrend(src, opts);
    expect(dates).toEqual(["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]);
    const s = trend["suv|30"];
    expect(s.competition).toEqual([null, null, 210000, 250000]);
    expect(s.n).toEqual([0, 0, 2, 2]);
    expect(s.ours).toEqual([150000, 150000, 150000, 150000]);
    expect(s.competition.filter((v) => v != null).length).toBeGreaterThanOrEqual(2);
  });

  it("el promedio es solo en $ y sin 'sin disponibilidad'", () => {
    const src = source([
      price("h1", 200000, "2026-12-07T12:00:00Z", "2027-01-06"),
      price("a1", 100, "2026-12-07T12:00:00Z", "2027-01-06", "usd"),
    ]);
    const { trend } = buildTrend(src, { ...opts, weeks: 1 });
    expect(trend["suv|30"]).toEqual({ competition: [200000], ours: [150000], n: [1] });
  });
});

describe("heatCell / competitionAverage", () => {
  it("cuenta con precio, sin disponibilidad y viejos; el promedio no incluye el sin disponibilidad", () => {
    const now = d("2026-12-07T15:00:00Z");
    const src = source([price("h1", 200000, "2026-11-20T12:00:00Z", "2027-01-06")], {
      stockouts: [
        {
          id: "s1",
          competitorId: "avis",
          categoryId: "suv",
          pickupDate: d("2027-01-06T00:00:00Z"),
          returnDate: d("2027-01-09T00:00:00Z"),
          days: 3,
          carLabel: null,
          note: null,
          location: null,
          quoteUrl: null,
          quotedAt: d("2026-12-07T12:00:00Z"),
          createdByName: "Bot",
        },
      ],
    });
    const { rows } = buildComparisonRows(src, { offsetDays: 30, now, toleranceDays: 7, staleDays: 7, rentalDays: 3 });
    expect(heatCell(rows[0])).toEqual({
      delta: -25,
      priced: 1,
      unavailable: 1,
      surveyed: 2,
      stale: true,
      hasUsd: false,
      occupancy: { free: 1, total: 1, pct: 0 },
    });
    expect(competitionAverage(rows[0])).toEqual({ avg: 200000, n: 1 });
  });
});
