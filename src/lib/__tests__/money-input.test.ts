import { describe, it, expect } from "vitest";
import { amountCanonicalToDisplay, amountDisplayToCanonical } from "@/lib/money-input";

describe("amountDisplayToCanonical", () => {
  it("quita los puntos de miles", () => {
    expect(amountDisplayToCanonical("150.000")).toBe("150000");
    expect(amountDisplayToCanonical("1.0005")).toBe("10005"); // se tipeó un dígito más
  });
  it("la coma es la decimal, con hasta dos decimales", () => {
    expect(amountDisplayToCanonical("150.000,5")).toBe("150000.5");
    expect(amountDisplayToCanonical("150,567")).toBe("150.56");
    expect(amountDisplayToCanonical("150,")).toBe("150.");
  });
  it("un punto tipeado al final, sin coma, pasa a ser la coma decimal", () => {
    expect(amountDisplayToCanonical("150.")).toBe("150.");
    expect(amountDisplayToCanonical("1.500,5.")).toBe("1500.5");
  });
  it("ignora $, espacios, letras y ceros a la izquierda", () => {
    expect(amountDisplayToCanonical("$ 1a2")).toBe("12");
    expect(amountDisplayToCanonical("007")).toBe("7");
    expect(amountDisplayToCanonical(",5")).toBe("0.5");
    expect(amountDisplayToCanonical("")).toBe("");
  });
});

describe("amountCanonicalToDisplay", () => {
  it("agrupa los miles con punto y usa coma decimal", () => {
    expect(amountCanonicalToDisplay("150000")).toBe("150.000");
    expect(amountCanonicalToDisplay("1234567.5")).toBe("1.234.567,5");
    expect(amountCanonicalToDisplay("150.")).toBe("150,");
    expect(amountCanonicalToDisplay("999")).toBe("999");
  });
  it("acepta coma decimal (valores precargados a mano)", () => {
    expect(amountCanonicalToDisplay("70,50")).toBe("70,50");
  });
  it("vacío queda vacío", () => {
    expect(amountCanonicalToDisplay("")).toBe("");
  });
  it("ida y vuelta", () => {
    for (const v of ["0.5", "10", "150000.25", "1000000"]) {
      expect(amountDisplayToCanonical(amountCanonicalToDisplay(v))).toBe(v);
    }
  });
});
