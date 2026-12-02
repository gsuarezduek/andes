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
