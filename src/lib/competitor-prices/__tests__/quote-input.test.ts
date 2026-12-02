import { describe, it, expect } from "vitest";
import { parseAmount, parseQuoteInput } from "../quote-input";

describe("parseAmount", () => {
  it("lee montos en formato argentino", () => {
    expect(parseAmount("246.333")).toBe(246333);
    expect(parseAmount("246333")).toBe(246333);
    expect(parseAmount("1.246.333")).toBe(1246333);
    expect(parseAmount("246.333,50")).toBe(246333.5);
    expect(parseAmount("82111,5")).toBe(82111.5);
    expect(parseAmount("$ 246.333")).toBe(246333);
    expect(parseAmount("1,234.50")).toBe(1234.5);
    expect(parseAmount("99.5")).toBe(99.5);
  });
  it("null si no es un número", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });
});

describe("parseQuoteInput", () => {
  const base = { pickupDate: "2026-12-08", returnDate: "2026-12-11", total: "246.333", currency: "ars", quoteUrl: "" };

  it("calcula días y precio por día (246.333 en 3 días → 82.111)", () => {
    expect(parseQuoteInput(base)).toEqual({
      pickupDate: "2026-12-08",
      returnDate: "2026-12-11",
      days: 3,
      totalPrice: 246333,
      dailyPrice: 82111,
      currency: "ars",
      quoteUrl: null,
      note: null,
      availability: "available",
      quotedModel: null,
      location: null,
    });
  });
  it("valida fechas, total y link", () => {
    expect(parseQuoteInput({ ...base, pickupDate: "" })).toEqual({ error: "Falta la fecha de retiro." });
    expect(parseQuoteInput({ ...base, returnDate: "2026-12-07" })).toEqual({ error: "La devolución no puede ser antes del retiro." });
    expect(parseQuoteInput({ ...base, total: "0" })).toEqual({ error: "Poné el precio total del alquiler." });
    expect(parseQuoteInput({ ...base, quoteUrl: "europcar" })).toEqual({ error: expect.any(String) });
  });
  it("guarda el link y la moneda", () => {
    const r = parseQuoteInput({ ...base, currency: "usd", total: "300", quoteUrl: "https://www.sixt.com.ar/x" });
    expect(r).toMatchObject({ currency: "usd", dailyPrice: 100, quoteUrl: "https://www.sixt.com.ar/x" });
  });
});

// v135: disponibilidad, modelo cotizado, lugar y "Sin disponibilidad".
import { parseBulkRows, parseStockoutInput, type BulkQuoteRow } from "../quote-input";

describe("parseQuoteInput — disponibilidad, modelo y lugar", () => {
  const base = { pickupDate: "2027-01-01", returnDate: "2027-01-04", total: "300.000", currency: "ars", quoteUrl: "" };
  it("por defecto disponible, sin modelo ni lugar", () => {
    const q = parseQuoteInput(base);
    expect(q).toMatchObject({ availability: "available", quotedModel: null, location: null });
  });
  it("guarda limitada, modelo cotizado y lugar", () => {
    const q = parseQuoteInput({ ...base, availability: "limited", quotedModel: " Ranger ", location: "Aeropuerto MDZ" });
    expect(q).toMatchObject({ availability: "limited", quotedModel: "Ranger", location: "Aeropuerto MDZ" });
  });
});

describe("parseStockoutInput", () => {
  it("no pide precio, sí fechas", () => {
    expect(parseStockoutInput({ pickupDate: "2027-01-01", returnDate: "2027-01-04", quoteUrl: "", note: "" })).toEqual({
      pickupDate: "2027-01-01",
      returnDate: "2027-01-04",
      days: 3,
      quoteUrl: null,
      note: null,
      location: null,
    });
    expect(parseStockoutInput({ pickupDate: "", returnDate: "2027-01-04", quoteUrl: "" })).toEqual({
      error: "Falta la fecha de retiro.",
    });
  });
});

describe("parseBulkRows", () => {
  const known = { competitorIds: new Set(["europcar", "avis"]), categoryIds: new Set(["eco", "pick"]) };
  const row = (over: Partial<BulkQuoteRow>): BulkQuoteRow => ({
    availability: "available",
    competitorId: "avis",
    categoryId: "pick",
    label: "Toyota Hilux",
    pickupDate: "2027-01-01",
    returnDate: "2027-01-04",
    total: "600.000",
    currency: "ars",
    quoteUrl: "",
    ...over,
  });

  it("guarda en un envío un sin disponibilidad sin precio y un precio sustituto con nota (caso del spec)", () => {
    const out = parseBulkRows(
      [
        row({ availability: "unavailable", competitorId: "europcar", categoryId: "eco", label: "", total: "" }),
        row({ quotedModel: "Ford Ranger", note: "prepago" }),
      ],
      known,
    );
    if ("rowErrors" in out) throw new Error(JSON.stringify(out.rowErrors));
    expect(out.stockouts).toHaveLength(1);
    expect(out.stockouts[0]).toMatchObject({ competitorId: "europcar", categoryId: "eco", carLabel: null });
    expect(out.stockouts[0].stockout.days).toBe(3);
    expect(out.prices).toHaveLength(1);
    expect(out.prices[0].quote).toMatchObject({ quotedModel: "Ford Ranger", note: "prepago", dailyPrice: 200000 });
  });

  it("sin disponibilidad exige categoría y fechas, no auto ni precio", () => {
    const out = parseBulkRows([row({ availability: "unavailable", categoryId: "", label: "", total: "" })], known);
    expect(out).toEqual({ rowErrors: { 0: "Sin disponibilidad: elegí la categoría que no tenían." } });
  });

  it("un precio sigue exigiendo auto y total", () => {
    expect(parseBulkRows([row({ label: "" })], known)).toEqual({ rowErrors: { 0: "Falta el auto." } });
    expect(parseBulkRows([row({ total: "" })], known)).toEqual({
      rowErrors: { 0: "Poné el precio total del alquiler." },
    });
  });

  it("no mezcla en un envío precio y sin disponibilidad para el mismo competidor, categoría y fechas", () => {
    const out = parseBulkRows([row({}), row({ availability: "unavailable", label: "", total: "" })], known);
    expect(out).toEqual({ rowErrors: { 1: "Contradice la fila 1: tiene precio para la misma categoría y fechas." } });
  });

  it("modelo cotizado igual al auto no cuenta como sustitución", () => {
    const out = parseBulkRows([row({ quotedModel: "toyota hilux" })], known);
    if ("rowErrors" in out) throw new Error("no debería fallar");
    expect(out.prices[0].quote.quotedModel).toBeNull();
  });
});
