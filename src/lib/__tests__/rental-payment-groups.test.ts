import { describe, expect, it } from "vitest";
import { groupRentalMovements, guaranteeStage } from "../rental-payment-groups";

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
