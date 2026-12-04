import { describe, it, expect } from "vitest";
import { normalizePhone, phoneVariants, phoneDigitForms } from "@/lib/whatsapp/phone";

describe("normalizePhone", () => {
  it("se queda solo con los dígitos y antepone +", () => {
    expect(normalizePhone("+54 9 261 123-4567")).toBe("+5492611234567");
  });

  it("agrega + si no lo tenía", () => {
    expect(normalizePhone("5492611234567")).toBe("+5492611234567");
  });
});

describe("phoneVariants", () => {
  it("incluye la forma con y sin +", () => {
    const variants = phoneVariants("+5492611234567");
    expect(variants).toContain("5492611234567");
    expect(variants).toContain("+5492611234567");
  });

  it("agrega la variante sin el 9 de celular argentino", () => {
    const variants = phoneVariants("+5492611234567");
    expect(variants).toContain("542611234567");
    expect(variants).toContain("+542611234567");
  });

  it("no agrega variante sin 9 para un número que no lo tiene", () => {
    const variants = phoneVariants("+12125551234");
    expect(variants).toEqual(["12125551234", "+12125551234"]);
  });
});

describe("phoneDigitForms", () => {
  const matches = (e164: string, typed: string) => phoneDigitForms(e164).includes(typed.replace(/\D/g, ""));

  it("encuentra el mismo celular argentino escrito de otras formas", () => {
    for (const typed of ["+54 9 261 123-4567", "54 261 1234567", "0261 15 123-4567", "(261) 1234567", "261 15 1234567"]) {
      expect(matches("+5492611234567", typed)).toBe(true);
    }
    expect(matches("+5492622456789", "02622 15 456789")).toBe(true); // código de área de 4
    expect(matches("+5491123456789", "011 15 2345-6789")).toBe(true); // de 2
  });

  it("no confunde números distintos ni extranjeros", () => {
    expect(matches("+5492611234567", "2611234568")).toBe(false);
    expect(matches("+5492611234567", "1234567")).toBe(false);
    expect(matches("+56912345678", "+56 9 1234 5678")).toBe(true);
    expect(matches("+56912345678", "12345678")).toBe(false);
  });
});
