import { describe, expect, it } from "vitest";
import { agreedGuarantee, groupRentalMovements, guaranteeStage, rentalGuaranteeViews } from "../rental-payment-groups";

const base = {
  id: "pago",
  type: "income" as "income" | "expense",
  amount: 100_000,
  currency: "ars" as "ars" | "usd",
  isGuarantee: false,
  guaranteeSourceId: null as string | null,
  guaranteeResolvedAt: null as Date | null,
};
const taken = { ...base, id: "garantia", amount: 300_000, isGuarantee: true };
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("groupRentalMovements", () => {
  it("separa el pago del alquiler de la garantía, sin sumarlos", () => {
    const g = groupRentalMovements([base, taken]);
    expect(ids(g.rental)).toEqual(["pago"]);
    expect(g.rentalTotal).toEqual({ ars: 100_000, usd: 0 });
    expect(ids(g.guarantee)).toEqual(["garantia"]);
    expect(g.guaranteeHeld).toEqual({ ars: 300_000, usd: 0 });
  });

  it("no mezcla pesos con dólares", () => {
    const g = groupRentalMovements([base, { ...base, id: "usd", amount: 50, currency: "usd" }]);
    expect(g.rentalTotal).toEqual({ ars: 100_000, usd: 50 });
  });

  it("una garantía resuelta ya no está en poder de la empresa; lo devuelto y lo cobrado van con ella", () => {
    const g = groupRentalMovements([
      base,
      { ...taken, guaranteeResolvedAt: new Date() },
      { ...base, id: "devuelto", type: "expense", amount: 250_000, isGuarantee: true, guaranteeSourceId: "garantia" },
      { ...base, id: "cobrado", amount: 50_000, guaranteeSourceId: "garantia" },
    ]);
    expect(ids(g.guarantee)).toEqual(["garantia", "devuelto", "cobrado"]);
    expect(g.guarantee.map(guaranteeStage)).toEqual(["taken", "returned", "charged"]);
    expect(g.guaranteeHeld).toEqual({ ars: 0, usd: 0 });
    expect(g.rentalTotal).toEqual({ ars: 100_000, usd: 0 });
  });

  it("un egreso vinculado a la reserva no es un pago del cliente", () => {
    const g = groupRentalMovements([{ ...base, id: "egreso", type: "expense" }, base]);
    expect(ids(g.rental)).toEqual(["pago"]);
    expect(ids(g.other)).toEqual(["egreso"]);
  });
});

describe("rentalGuaranteeViews", () => {
  const take = { ...taken, paymentMethodName: "Efectivo", createdAt: new Date("2026-12-20T15:00:00Z") };
  const row = (o: Partial<typeof take>) => ({ ...take, isGuarantee: false, id: "x", ...o });

  it("una garantía sin resolver queda sin devolver, con la cuenta donde entró", () => {
    const [v] = rentalGuaranteeViews([row({ id: "pago" }), take]);
    expect(v).toMatchObject({ id: "garantia", amount: 300_000, accountName: "Efectivo", status: "held", returnedFrom: null });
  });

  it("devuelta entera, en parte o cobrada", () => {
    const resolved = { ...take, guaranteeResolvedAt: new Date("2026-12-23T12:00:00Z") };
    const back = row({ id: "dev", type: "expense", isGuarantee: true, guaranteeSourceId: "garantia", paymentMethodName: "Galicia" });
    expect(rentalGuaranteeViews([resolved, back])[0]).toMatchObject({
      status: "returned",
      returnedAmount: 300_000,
      chargedAmount: 0,
      returnedFrom: "Galicia",
    });
    const partial = rentalGuaranteeViews([
      { ...resolved, guaranteeReturnedAmount: 250_000, guaranteeChargedAmount: 50_000 },
      { ...back, amount: 250_000 },
      row({ id: "cob", amount: 50_000, guaranteeSourceId: "garantia" }),
    ])[0];
    expect(partial).toMatchObject({ status: "partial", returnedAmount: 250_000, chargedAmount: 50_000 });
    const charged = rentalGuaranteeViews([{ ...resolved, guaranteeReturnedAmount: 0, guaranteeChargedAmount: 300_000 }])[0];
    expect(charged.status).toBe("charged");
  });
});

describe("agreedGuarantee", () => {
  it("solo después de la entrega y sin garantía en Caja", () => {
    const p = { deductible: 500_000, guaranteeForm: " Tarjeta Visa " };
    expect(agreedGuarantee(p, true, false)).toEqual({ amount: 500_000, form: "Tarjeta Visa" });
    expect(agreedGuarantee(p, false, false)).toBeNull();
    expect(agreedGuarantee(p, true, true)).toBeNull();
    expect(agreedGuarantee({ deductible: 0, guaranteeForm: "" }, true, false)).toBeNull();
    expect(agreedGuarantee(null, true, false)).toBeNull();
  });
});
