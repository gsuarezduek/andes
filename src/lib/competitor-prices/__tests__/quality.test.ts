import { describe, it, expect } from "vitest";
import { buildQualityView } from "../quality";
import type { ComparisonCell, ComparisonRow } from "../comparison";

const competitors = ["Hertz", "Europcar", "Sixt", "Avis", "Budget"].map((name) => ({ id: name.toLowerCase(), name }));
const cell = (over: Partial<ComparisonCell> = {}): ComparisonCell => ({
  source: "manual",
  price: 100,
  currency: "ars",
  status: "verified",
  checkedAt: new Date("2026-11-30T12:00:00Z"),
  stale: false,
  sourceUrl: null,
  pickupDate: "2026-12-02",
  returnDate: "2026-12-05",
  totalPrice: 300,
  days: 3,
  carLabel: "Cronos",
  createdByName: "Bot",
  note: null,
  recordId: "x",
  availability: "available",
  quotedModel: null,
  location: null,
  ...over,
});
const row = (categoryId: string, cells: Record<string, ComparisonCell>): ComparisonRow => ({
  categoryId,
  categoryLabel: categoryId === "eco" ? "Económicos" : "SUV",
  ourPrice: null,
  cells,
  deltaPercent: null,
  hasUsd: false,
  occupancy: null,
});
const all = (over: Record<string, ComparisonCell | undefined> = {}) =>
  Object.fromEntries(
    competitors.map((c) => [c.id, c.id in over ? over[c.id] : cell()]).filter(([, v]) => v !== undefined),
  ) as Record<string, ComparisonCell>;
const opts = { offsetDays: 0, targetKey: "2026-12-02", rentalDays: 3 };

describe("buildQualityView", () => {
  it("todo cargado salvo Sixt/Económicos → lista exactamente ese faltante", () => {
    const v = buildQualityView([row("eco", all({ sixt: undefined })), row("suv", all())], competitors, opts);
    expect(v.total).toBe(10);
    expect(v.counts).toEqual({ quoted: 9, limited: 0, unavailable: 0, missing: 1 });
    expect(v.missing).toEqual([
      { competitorId: "sixt", competitorName: "Sixt", categoryId: "eco", categoryLabel: "Económicos", status: "missing", lastQuotedAt: null },
    ]);
    expect([v.pickupKey, v.returnKey]).toEqual(["2026-12-02", "2026-12-05"]);
  });
  it("con 'sin disponibilidad' deja de faltar; limitada cuenta como cotizada aparte", () => {
    const v = buildQualityView(
      [row("eco", all({ sixt: cell({ availability: "unavailable", price: null }), avis: cell({ availability: "limited" }) }))],
      competitors,
      opts,
    );
    expect(v.counts).toEqual({ quoted: 3, limited: 1, unavailable: 1, missing: 0 });
  });
  it("un dato viejo falta (con la fecha del último)", () => {
    const old = new Date("2026-11-20T12:00:00Z");
    const v = buildQualityView([row("eco", all({ hertz: cell({ stale: true, checkedAt: old }) }))], competitors, opts);
    expect(v.missing).toMatchObject([{ competitorId: "hertz", lastQuotedAt: old }]);
  });
});
