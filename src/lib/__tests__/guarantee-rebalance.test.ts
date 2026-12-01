import { describe, expect, it } from "vitest";
import { guaranteeSideOf, rebalanceGuarantee } from "@/lib/guarantee-rebalance";

describe("guaranteeSideOf", () => {
  it("el egreso marcado como garantía es la devolución", () => {
    expect(guaranteeSideOf({ type: "expense", isGuarantee: true })).toBe("returned");
  });
  it("el ingreso derivado es lo que la empresa se quedó", () => {
    expect(guaranteeSideOf({ type: "income", isGuarantee: false })).toBe("kept");
  });
});

describe("rebalanceGuarantee", () => {
  it("devolución total corregida a menos: crea el ingreso por la diferencia", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "returned", newAmount: 97000, sameSideOthers: 0, counterpartAmount: null }),
    ).toEqual({ ok: true, returned: 97000, kept: 3000, counterpart: { action: "create", amount: 3000 } });
  });

  it("devolución parcial corregida: ajusta el ingreso que ya existía", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "returned", newAmount: 95000, sameSideOthers: 0, counterpartAmount: 3000 }),
    ).toEqual({ ok: true, returned: 95000, kept: 5000, counterpart: { action: "update", amount: 5000 } });
  });

  it("devolución corregida al total: borra el ingreso que sobraba", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "returned", newAmount: 100000, sameSideOthers: 0, counterpartAmount: 3000 }),
    ).toEqual({ ok: true, returned: 100000, kept: 0, counterpart: { action: "delete" } });
  });

  it("cobro corregido: ajusta la devolución del resto", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "kept", newAmount: 10000, sameSideOthers: 0, counterpartAmount: 80000 }),
    ).toEqual({ ok: true, returned: 90000, kept: 10000, counterpart: { action: "update", amount: 90000 } });
  });

  it("cobro total corregido a menos: crea la devolución del resto", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "kept", newAmount: 60000, sameSideOthers: 0, counterpartAmount: null }),
    ).toEqual({ ok: true, returned: 40000, kept: 60000, counterpart: { action: "create", amount: 40000 } });
  });

  it("sin diferencia con el otro lado no toca nada", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "returned", newAmount: 97000, sameSideOthers: 0, counterpartAmount: 3000 }),
    ).toEqual({ ok: true, returned: 97000, kept: 3000, counterpart: { action: "none" } });
  });

  it("no deja superar lo tomado", () => {
    expect(
      rebalanceGuarantee({ total: 100000, side: "returned", newAmount: 100001, sameSideOthers: 0, counterpartAmount: null }),
    ).toEqual({ ok: false, error: "No podés devolver más de lo que se tomó de garantía." });
  });

  it("redondea centavos", () => {
    expect(
      rebalanceGuarantee({ total: 100.3, side: "returned", newAmount: 100.1, sameSideOthers: 0, counterpartAmount: null }),
    ).toEqual({ ok: true, returned: 100.1, kept: 0.2, counterpart: { action: "create", amount: 0.2 } });
  });
});
