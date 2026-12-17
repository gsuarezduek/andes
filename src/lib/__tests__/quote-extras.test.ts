import { describe, expect, it } from "vitest";
import type { WebExtra } from "@/lib/rental-price";
import {
  formatExtrasLine,
  parseQuoteExtras,
  quoteExtraChoices,
  quoteDayRent,
  quoteExtrasFromChoices,
  quoteExtrasLabel,
  quoteExtrasTotal,
} from "@/lib/quote-extras";
import { newRentalHref, wallTimeParam } from "@/lib/new-rental-link";

const CATALOG: WebExtra[] = [
  { wpId: 1, name: "200km autos", cost: 20000, perDay: false, hasMany: true },
  { wpId: 4, name: "Silla de bebé", cost: 5000, perDay: true, hasMany: true },
  { wpId: 5, name: "GPS", cost: 10000, perDay: false, hasMany: false },
];

describe("quoteExtrasFromChoices", () => {
  it("congela nombre e importe con los días del presupuesto", () => {
    const extras = quoteExtrasFromChoices(
      [
        { wpId: 4, qty: 2 },
        { wpId: 5, qty: 3 },
        { wpId: 99, qty: 1 },
        { wpId: 1, qty: 0 },
      ],
      CATALOG,
      3,
    );
    expect(extras).toEqual([
      { wpId: 4, name: "Silla de bebé", qty: 2, amount: 30000 },
      { wpId: 5, name: "GPS", qty: 1, amount: 10000 },
    ]);
    expect(quoteExtrasTotal(extras)).toBe(40000);
    expect(quoteExtrasLabel(extras)).toBe("Silla de bebé ×2, GPS");
    expect(quoteExtraChoices(extras)).toEqual([
      { wpId: 4, qty: 2 },
      { wpId: 5, qty: 1 },
    ]);
  });
});

describe("quoteExtrasFromChoices — permiso de cruce a Chile (v247)", () => {
  it("vale un día del alquiler del presupuesto", () => {
    const chile: WebExtra = { wpId: 7, name: "Permiso cruce a Chile", cost: 1, perDay: false, hasMany: false };
    expect(quoteExtrasFromChoices([{ wpId: 7, qty: 1 }], [chile], 4, 85000)).toEqual([
      { wpId: 7, name: "Permiso cruce a Chile", qty: 1, amount: 85000 },
    ]);
  });
});

describe("quoteDayRent", () => {
  const tiers = [
    { fromDays: 7, percent: 10 },
    { fromDays: 15, percent: 15 },
  ];

  it("aplica el descuento por alquiler largo al alquiler de lista antes de dividir", () => {
    expect(quoteDayRent(700000, 7, tiers)).toBe(90000);
    expect(quoteDayRent(1500000, 15, tiers)).toBe(85000);
  });

  it("sin tramo alcanzado, alquiler ÷ días; sin alquiler, null", () => {
    expect(quoteDayRent(400000, 4, tiers)).toBe(100000);
    expect(quoteDayRent(null, 4, tiers)).toBeNull();
    expect(quoteDayRent(Number.NaN, 4, tiers)).toBeNull();
  });
});

describe("parseQuoteExtras", () => {
  it("descarta lo inválido", () => {
    expect(parseQuoteExtras(null)).toEqual([]);
    expect(parseQuoteExtras([{ wpId: 1, name: "x", qty: 1, amount: 5 }, { wpId: "2" }, { wpId: 3, name: "y", qty: 0, amount: 1 }])).toEqual([
      { wpId: 1, name: "x", qty: 1, amount: 5 },
    ]);
  });
});

describe("formatExtrasLine", () => {
  it("una línea para el mensaje de WhatsApp", () => {
    expect(formatExtrasLine([])).toBeNull();
    expect(formatExtrasLine([{ wpId: 4, name: "Silla de bebé", qty: 2, amount: 30000 }])).toMatch(
      /^➕ Extras: Silla de bebé ×2 \(\$\s?30\.000\) \(incluidos en el total\)$/,
    );
  });
});

describe("newRentalHref", () => {
  it("arma el link al alta", () => {
    expect(newRentalHref({ quoteId: "q1" })).toBe("/rentals/new?quote=q1");
    expect(newRentalHref({ vehicleId: "v1", start: "2027-01-10T09:00", end: "2027-01-12T09:00", conversationId: null })).toBe(
      "/rentals/new?vehicle=v1&from=2027-01-10T09%3A00&to=2027-01-12T09%3A00",
    );
  });

  it("solo acepta fechas con la forma esperada", () => {
    expect(wallTimeParam("2027-01-10T09:00")).toBe("2027-01-10T09:00");
    expect(wallTimeParam("2027-01-10")).toBeNull();
    expect(wallTimeParam(undefined)).toBeNull();
  });
});
