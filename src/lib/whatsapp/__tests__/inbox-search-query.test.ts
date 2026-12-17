import { describe, expect, it } from "vitest";
import { escapeLike, matchesNameOrPhone, phoneMatches, phoneQuery } from "@/lib/whatsapp/inbox-search-query";

const PHONE = "+5492615551234";

describe("buscador de la bandeja (v250)", () => {
  it("escapa los comodines de LIKE", () => {
    expect(escapeLike("50% off_ya\\")).toBe("50\\% off\\_ya\\\\");
    expect(escapeLike("hola")).toBe("hola");
  });

  it("reconoce un teléfono tipeado con espacios, guiones o +", () => {
    expect(phoneQuery("261 555-1234")).toEqual({ digits: "2615551234", suffix: "5551234" });
    expect(phoneQuery("+54 9 261 555 1234")?.digits).toBe("5492615551234");
    expect(phoneQuery("0261 15 555 1234")).toEqual({ digits: "261155551234", suffix: "5551234" });
    expect(phoneQuery("555")).toEqual({ digits: "555", suffix: null });
  });

  it("no toma como teléfono un texto o menos de 3 dígitos", () => {
    expect(phoneQuery("maria")).toBeNull();
    expect(phoneQuery("auto 2")).toBeNull();
    expect(phoneQuery("12")).toBeNull();
    expect(phoneQuery("00")).toBeNull();
  });

  it("encuentra el número en cualquier formato habitual", () => {
    for (const typed of ["261 555-1234", "+54 9 261 555 1234", "0261 15 555 1234", "261 15 5551234", "5551234", "(261) 555"]) {
      const query = phoneQuery(typed);
      expect(query, typed).not.toBeNull();
      expect(phoneMatches(PHONE, query!), typed).toBe(true);
    }
    expect(phoneMatches(PHONE, phoneQuery("261 555 9999")!)).toBe(false);
    // Buenos Aires: área de 2 dígitos, con 15.
    expect(phoneMatches("+5491144445555", phoneQuery("011 15 4444-5555")!)).toBe(true);
  });

  it("filtra por nombre sin mayúsculas ni tildes, o por teléfono", () => {
    expect(matchesNameOrPhone("María José Núñez", PHONE, "maria")).toBe(true);
    expect(matchesNameOrPhone("María José Núñez", PHONE, "NUNEZ")).toBe(true);
    expect(matchesNameOrPhone("Maria", PHONE, "maría")).toBe(true);
    expect(matchesNameOrPhone(null, PHONE, "261 555")).toBe(true);
    expect(matchesNameOrPhone("Pedro", PHONE, "juan")).toBe(false);
    expect(matchesNameOrPhone("Pedro", PHONE, "  ")).toBe(true);
  });
});
