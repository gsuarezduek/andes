import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, syncExpenseCommission, syncAutoInvoice } = vi.hoisted(() => ({
  prismaMock: {
    paymentMethod: { findUnique: vi.fn(), findMany: vi.fn() },
    cashMovementCategory: { findFirst: vi.fn() },
  },
  syncExpenseCommission: vi.fn(),
  syncAutoInvoice: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/commissions-sync", () => ({ syncExpenseCommission }));
vi.mock("@/lib/auto-invoice", () => ({ syncAutoInvoice }));

import { prepareMaintenanceCost, readMaintenanceCostForm, writeMaintenanceCost } from "@/lib/maintenance-debt";

const user = { id: "u1", name: "Gastón" };
const accounts: Record<string, object> = {
  cash: { id: "cash", name: "Efectivo", ownership: "own", requiresNote: false, active: true, isBitcoin: false },
  vault: { id: "vault", name: "Caja Socios", ownership: "own", requiresNote: false, active: true, isBitcoin: false },
  btc: { id: "btc", name: "Bitcoin", ownership: "own", requiresNote: false, active: true, isBitcoin: true },
  misc: { id: "misc", name: "Otros", ownership: "misc", requiresNote: true, active: true },
  shop: { id: "shop", name: "Taller Pérez", ownership: "provider", requiresNote: false, active: true },
};

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

function prepare(fields: Record<string, string>, canSeeFinanceOnly = false) {
  return prepareMaintenanceCost({
    form: readMaintenanceCostForm(form(fields)),
    amount: 45000,
    description: "Service — Onix: aceite",
    user,
    canSeeFinanceOnly,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.paymentMethod.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => accounts[where.id] ?? null);
  // "Solo Finanzas": la Caja Socios no la ve un empleado.
  prismaMock.paymentMethod.findMany.mockResolvedValue([{ id: "vault" }]);
  prismaMock.cashMovementCategory.findFirst.mockResolvedValue({ id: "cat1", name: "Mantenimiento" });
});

describe("costo de un mantenimiento (v189)", () => {
  it("por defecto queda como deuda del proveedor, sin egreso", async () => {
    const r = await prepare({ accountId: "shop" });
    expect(r?.expense).toBeNull();
    expect(r?.debt).toMatchObject({ type: "debt", amount: 45000, recipientPaymentMethodId: "shop" });
  });

  it("«No cargar deuda» no carga nada en Caja", async () => {
    expect(await prepare({ skipDebt: "on", accountId: "shop" })).toBeNull();
  });

  it("ya pagado desde Efectivo a «Otros»: un egreso, sin deuda", async () => {
    const r = await prepare({
      costMode: "paid",
      costOriginId: "cash",
      costRecipientId: "misc",
      costRecipientNote: "gomería",
      costCategoryId: "cat1",
    });
    expect(r?.debt).toBeNull();
    expect(r?.expense).toMatchObject({
      type: "expense",
      amount: 45000,
      paymentMethodId: "cash",
      paymentMethodName: "Efectivo",
      recipientPaymentMethodId: "misc",
      recipientPaymentMethodName: "Otros",
      recipientPaymentMethodNote: "gomería",
      categoryName: "Mantenimiento",
    });
  });

  it("ya pagado a un proveedor: deuda + pago, así su cuenta corriente queda en cero", async () => {
    const r = await prepare({ costMode: "paid", costOriginId: "cash", costRecipientId: "shop" });
    expect(r?.debt).toMatchObject({ type: "debt", recipientPaymentMethodId: "shop" });
    expect(r?.expense).toMatchObject({ type: "expense", paymentMethodId: "cash", recipientPaymentMethodId: "shop" });
  });

  it("ya pagado exige un origen propio y visible, y la aclaración del destino si la cuenta la pide", async () => {
    await expect(prepare({ costMode: "paid" })).rejects.toThrow("de qué cuenta salió");
    await expect(prepare({ costMode: "paid", costOriginId: "shop" })).rejects.toThrow("cuenta propia");
    await expect(prepare({ costMode: "paid", costOriginId: "btc" })).rejects.toThrow("cuenta propia");
    await expect(prepare({ costMode: "paid", costOriginId: "vault" })).rejects.toThrow("cuenta propia");
    await expect(prepare({ costMode: "paid", costOriginId: "cash", costRecipientId: "misc" })).rejects.toThrow(
      "destino requiere",
    );
    await expect(prepare({ costMode: "paid", costOriginId: "cash", costRecipientId: "vault" })).rejects.toThrow(
      "cuenta ajena",
    );
    // Con acceso de Finanzas, la cuenta reservada sí sirve de origen.
    expect((await prepare({ costMode: "paid", costOriginId: "vault" }, true))?.expense).toMatchObject({
      paymentMethodId: "vault",
    });
  });

  it("al escribir el egreso le aplica la comisión del medio de pago", async () => {
    const tx = { cashMovement: { create: vi.fn(async () => ({ id: "m1" })) } };
    const prepared = await prepare({ costMode: "paid", costOriginId: "cash", costRecipientId: "shop" });
    await writeMaintenanceCost(tx as never, prepared, user);
    expect(tx.cashMovement.create).toHaveBeenCalledTimes(2);
    expect(syncExpenseCommission).toHaveBeenCalledWith(tx, "m1", user);
    expect(syncAutoInvoice).toHaveBeenCalledWith(tx, "m1");
  });
});
