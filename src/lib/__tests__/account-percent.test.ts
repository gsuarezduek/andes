import { describe, expect, it } from "vitest";
import { allowsOptionalDiscount, splitAccountPercent } from "@/lib/account-percent";

const own = { ownership: "own", isBitcoin: false };

describe("splitAccountPercent", () => {
  it("en una cuenta propia, un % negativo pasa a ser el descuento opcional", () => {
    expect(splitAccountPercent({ ...own, adjustmentPercent: -10, optionalDiscountPercent: null })).toEqual({
      adjustmentPercent: null,
      optionalDiscountPercent: 10,
    });
  });

  it("si ya tenía uno opcional, manda ese y no se suman", () => {
    expect(splitAccountPercent({ ...own, adjustmentPercent: -10, optionalDiscountPercent: 5 })).toEqual({
      adjustmentPercent: null,
      optionalDiscountPercent: 5,
    });
  });

  it("un recargo se sigue aplicando siempre y convive con el descuento opcional", () => {
    expect(splitAccountPercent({ ...own, adjustmentPercent: 6, optionalDiscountPercent: 5 })).toEqual({
      adjustmentPercent: 6,
      optionalDiscountPercent: 5,
    });
    expect(splitAccountPercent({ ...own, adjustmentPercent: null, optionalDiscountPercent: 0 })).toEqual({
      adjustmentPercent: null,
      optionalDiscountPercent: null,
    });
  });

  it("en una cuenta de un asociado el descuento también es opcional (v306)", () => {
    const associate = { ownership: "associate", isBitcoin: false };
    expect(splitAccountPercent({ ...associate, adjustmentPercent: -10, optionalDiscountPercent: null })).toEqual({
      adjustmentPercent: null,
      optionalDiscountPercent: 10,
    });
    expect(splitAccountPercent({ ...associate, adjustmentPercent: null, optionalDiscountPercent: 5 })).toEqual({
      adjustmentPercent: null,
      optionalDiscountPercent: 5,
    });
  });

  it.each(["provider", "misc"])("una cuenta %s conserva el signo y no tiene descuento opcional", (ownership) => {
    expect(
      splitAccountPercent({ ownership, isBitcoin: false, adjustmentPercent: -5, optionalDiscountPercent: 5 }),
    ).toEqual({ adjustmentPercent: -5, optionalDiscountPercent: null });
  });
});

describe("allowsOptionalDiscount", () => {
  it("propias y asociados sí; Bitcoin, proveedores y varios no", () => {
    expect(allowsOptionalDiscount(own)).toBe(true);
    expect(allowsOptionalDiscount({ ownership: "associate", isBitcoin: false })).toBe(true);
    expect(allowsOptionalDiscount({ ownership: "own", isBitcoin: true })).toBe(false);
    expect(allowsOptionalDiscount({ ownership: "provider", isBitcoin: false })).toBe(false);
    expect(allowsOptionalDiscount({ ownership: "misc", isBitcoin: false })).toBe(false);
  });
});
