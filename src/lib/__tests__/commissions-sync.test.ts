import { describe, expect, it, vi, beforeEach } from "vitest";

import {
  syncCommission,
  syncExpenseCommission,
  deleteCommissionOf,
  removeSkippedExpenseCommission,
} from "@/lib/commissions-sync";

const actor = { id: "u1", name: "Admin" };

const method = {
  id: "pm1",
  name: "Tarjeta",
  commissionPercent: 3,
  commissionFixed: null,
  commissionCategory: { id: "cat1", name: "Comisiones" },
};

function income(overrides: Record<string, unknown> = {}) {
  return {
    id: "inc1",
    type: "income",
    description: "Seña — Juan",
    amount: 10_000,
    currency: "ars",
    deletedAt: null,
    isGuarantee: false,
    needsConfirmation: false,
    paymentMethod: method,
    ...overrides,
  };
}

let tx: {
  cashMovement: {
    findUnique: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  cashMovementEdit: { create: ReturnType<typeof vi.fn> };
};

function setup(inc: unknown, existing: unknown = null) {
  tx = {
    cashMovement: {
      findUnique: vi.fn().mockResolvedValue(inc),
      findFirst: vi.fn().mockResolvedValue(existing),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    cashMovementEdit: { create: vi.fn().mockResolvedValue({}) },
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = () => syncCommission(tx as any, "inc1", actor);

const existingCommission = {
  id: "com1",
  amount: 300,
  currency: "ars",
  paymentMethodId: "pm1",
  paymentMethodName: "Tarjeta",
  categoryId: "cat1",
  categoryName: "Comisiones",
};

beforeEach(() => vi.clearAllMocks());

describe("syncCommission", () => {
  it("crea el egreso de comisión de la misma cuenta, con la categoría, sin reserva", async () => {
    setup(income());
    await run();
    expect(tx.cashMovement.create).toHaveBeenCalledOnce();
    expect(tx.cashMovement.create.mock.calls[0][0].data).toMatchObject({
      type: "expense",
      amount: 300,
      currency: "ars",
      paymentMethodId: "pm1",
      categoryId: "cat1",
      commissionSourceId: "inc1",
      createdByName: "Admin",
    });
    expect(tx.cashMovement.create.mock.calls[0][0].data.rentalId).toBeUndefined();
  });

  it("no crea nada si el medio no tiene comisión", async () => {
    setup(income({ paymentMethod: { ...method, commissionPercent: null, commissionFixed: null } }));
    await run();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });

  it("no aplica a garantías, a ingresos sin confirmar ni a egresos", async () => {
    for (const o of [{ isGuarantee: true }, { needsConfirmation: true }, { type: "expense" }]) {
      setup(income(o));
      await run();
      expect(tx.cashMovement.create).not.toHaveBeenCalled();
    }
  });

  it("es idempotente: si la comisión ya está bien, no toca nada", async () => {
    setup(income(), existingCommission);
    await run();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
    expect(tx.cashMovement.update).not.toHaveBeenCalled();
    expect(tx.cashMovementEdit.create).not.toHaveBeenCalled();
  });

  it("recalcula el monto si el ingreso cambió y deja constancia", async () => {
    setup(income({ amount: 20_000 }), existingCommission);
    await run();
    expect(tx.cashMovement.update.mock.calls[0][0].data).toMatchObject({ amount: 600 });
    expect(tx.cashMovementEdit.create.mock.calls[0][0].data).toMatchObject({
      cashMovementId: "com1",
      action: "updated",
      changes: [{ field: "Monto", from: expect.stringContaining("300"), to: expect.stringContaining("600") }],
    });
  });

  it("elimina la comisión si el ingreso pasó a un medio sin comisión", async () => {
    setup(income({ paymentMethod: { ...method, commissionPercent: null } }), existingCommission);
    await run();
    expect(tx.cashMovement.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
    expect(tx.cashMovementEdit.create.mock.calls[0][0].data.action).toBe("deleted");
  });

  describe("desde una edición (createIfMissing: false, v190)", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const runEdit = () => syncCommission(tx as any, "inc1", actor, { createIfMissing: false });

    it("no crea una comisión nueva si el ingreso no tenía (p. ej. se borró a mano)", async () => {
      setup(income({ amount: 20_000 }));
      await runEdit();
      expect(tx.cashMovement.create).not.toHaveBeenCalled();
      expect(tx.cashMovement.update).not.toHaveBeenCalled();
    });

    it("sí recalcula la que ya existe", async () => {
      setup(income({ amount: 20_000 }), existingCommission);
      await runEdit();
      expect(tx.cashMovement.create).not.toHaveBeenCalled();
      expect(tx.cashMovement.update.mock.calls[0][0].data).toMatchObject({ amount: 600 });
    });

    it("sí elimina la que ya no corresponde", async () => {
      setup(income({ paymentMethod: { ...method, commissionPercent: null } }), existingCommission);
      await runEdit();
      expect(tx.cashMovement.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
    });
  });
});

describe("deleteCommissionOf", () => {
  it("elimina la comisión vinculada al ingreso borrado", async () => {
    setup(null, existingCommission);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deleteCommissionOf(tx as any, "inc1", actor);
    expect(tx.cashMovement.update).toHaveBeenCalledOnce();
    expect(tx.cashMovementEdit.create.mock.calls[0][0].data.action).toBe("deleted");
  });
  it("no hace nada si el ingreso no tenía comisión", async () => {
    setup(null, null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deleteCommissionOf(tx as any, "inc1", actor);
    expect(tx.cashMovement.update).not.toHaveBeenCalled();
  });
});

describe("syncExpenseCommission (v184)", () => {
  // «SAS Mercado Pago»: 0,6% por egreso, a la categoría «Comisiones» (catCom).
  const mp = {
    id: "pmMP",
    name: "SAS Mercado Pago",
    expenseCommissionMode: "custom",
    commissionPercent: null,
    commissionFixed: null,
    commissionCategory: null,
    expenseCommissionPercent: 0.6,
    expenseCommissionFixed: null,
    expenseCommissionCategory: { id: "catCom", name: "Comisiones" },
  };
  function expense(overrides: Record<string, unknown> = {}) {
    return {
      id: "exp1",
      type: "expense",
      description: "Compra repuestos",
      amount: 10_000,
      currency: "ars",
      createdAt: new Date("2026-12-10T15:00:00Z"),
      deletedAt: null,
      isGuarantee: false,
      commissionSourceId: null,
      skipCommission: false,
      categoryId: "catOp",
      paymentMethod: mp,
      ...overrides,
    };
  }
  function setupExpense(exp: unknown, existing: unknown = null) {
    setup(exp, existing);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (tx as any).paymentMethod = {
      findMany: vi.fn().mockResolvedValue([{ commissionCategoryId: null, expenseCommissionCategoryId: "catCom" }]),
    };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const runExpense = () => syncExpenseCommission(tx as any, "exp1", actor);

  it("un egreso común (categoría Operativo) genera el 0,6%", async () => {
    setupExpense(expense());
    await runExpense();
    expect(tx.cashMovement.create).toHaveBeenCalledOnce();
    expect(tx.cashMovement.create.mock.calls[0][0].data).toMatchObject({
      amount: 60,
      categoryId: "catCom",
      commissionSourceId: "exp1",
    });
  });

  it("un egreso de la categoría de comisiones no genera comisión", async () => {
    setupExpense(expense({ categoryId: "catCom", amount: 6_324.57 }));
    await runExpense();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });

  it("un egreso marcado «Sin comisión automática» no genera comisión", async () => {
    setupExpense(expense({ skipCommission: true }));
    await runExpense();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });

  it("una comisión automática (commissionSourceId) no genera otra", async () => {
    setupExpense(expense({ commissionSourceId: "inc1" }));
    await runExpense();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });

  it("si al editar un egreso marcado ya tenía comisión, la elimina", async () => {
    setupExpense(expense({ skipCommission: true }), { ...existingCommission, paymentMethodId: "pmMP" });
    await runExpense();
    expect(tx.cashMovement.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
  });

  it("al editar (createIfMissing: false) un egreso sin comisión no se la crea", async () => {
    setupExpense(expense({ amount: 20_000 }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await syncExpenseCommission(tx as any, "exp1", actor, { createIfMissing: false });
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });
});

describe("removeSkippedExpenseCommission (v195)", () => {
  function setupEdited(exp: unknown, existing: unknown = { id: "com1" }) {
    setup(exp, existing);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (tx as any).paymentMethod = {
      findMany: vi.fn().mockResolvedValue([{ commissionCategoryId: null, expenseCommissionCategoryId: "catCom" }]),
    };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const runRemove = () => removeSkippedExpenseCommission(tx as any, "exp1", actor);

  it("un egreso que pasa a Comisiones pierde su comisión automática", async () => {
    setupEdited({ type: "expense", skipCommission: false, categoryId: "catCom" });
    await runRemove();
    expect(tx.cashMovement.update).toHaveBeenCalledOnce();
    expect(tx.cashMovement.update.mock.calls[0][0].where).toEqual({ id: "com1" });
    expect(tx.cashMovement.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
    expect(tx.cashMovementEdit.create.mock.calls[0][0].data.action).toBe("deleted");
  });

  it("pasar a otra categoría cualquiera no toca la comisión", async () => {
    setupEdited({ type: "expense", skipCommission: false, categoryId: "catTaller" });
    await runRemove();
    expect(tx.cashMovement.update).not.toHaveBeenCalled();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });

  it("sin comisión previa no hace nada", async () => {
    setupEdited({ type: "expense", skipCommission: false, categoryId: "catCom" }, null);
    await runRemove();
    expect(tx.cashMovement.update).not.toHaveBeenCalled();
  });

  it("no aplica a ingresos", async () => {
    setupEdited({ type: "income", skipCommission: false, categoryId: "catCom" });
    await runRemove();
    expect(tx.cashMovement.update).not.toHaveBeenCalled();
  });
});
