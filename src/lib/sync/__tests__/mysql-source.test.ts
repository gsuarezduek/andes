import { describe, it, expect } from "vitest";
import { couponCode, parseIdList, parseLosOverride, paymentMethodName } from "@/lib/sync/mysql-source";

describe("couponCode", () => {
  it("extrae solo el código del formato real de VikRentCar (%;monto;código)", () => {
    expect(couponCode("10;23000;MDZLOVER")).toBe("MDZLOVER");
  });

  it("si no hay ';' asume que el valor ya es el código tal cual", () => {
    expect(couponCode("MDZLOVER")).toBe("MDZLOVER");
  });

  it("recorta espacios alrededor de cada segmento", () => {
    expect(couponCode(" 10 ; 23000 ; MDZLOVER ")).toBe("MDZLOVER");
  });

  it("null o vacío → null", () => {
    expect(couponCode(null)).toBeNull();
    expect(couponCode("")).toBeNull();
    expect(couponCode("  ")).toBeNull();
  });
});

describe("paymentMethodName (regresión, sin cambios en este fix)", () => {
  it("sigue extrayendo el nombre después del '='", () => {
    expect(paymentMethodName("8=Stripe")).toBe("Stripe");
  });
});

describe("parseLosOverride / parseIdList (locfees y lugares por modelo)", () => {
  it("parsea el formato de VikRentCar e ignora basura", () => {
    expect(parseLosOverride("3:20000_7:0_")).toEqual([
      { days: 3, cost: 20000 },
      { days: 7, cost: 0 },
    ]);
    expect(parseLosOverride("")).toEqual([]);
    expect(parseLosOverride(null)).toEqual([]);
    expect(parseLosOverride("x:1_4:_")).toEqual([]);
  });

  it("lista de ids separada por ';', vacía = todos los lugares", () => {
    expect(parseIdList("1;3;5;")).toEqual([1, 3, 5]);
    expect(parseIdList("")).toEqual([]);
    expect(parseIdList(null)).toEqual([]);
  });
});
