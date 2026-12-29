import { describe, expect, it } from "vitest";
import { splitAccountPercent } from "@/lib/account-percent";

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

  it("una cuenta ajena conserva el signo y no tiene descuento opcional", () => {
    expect(
      splitAccountPercent({ ownership: "associate", isBitcoin: false, adjustmentPercent: -5, optionalDiscountPercent: 5 }),
    ).toEqual({ adjustmentPercent: -5, optionalDiscountPercent: null });
  });
});
