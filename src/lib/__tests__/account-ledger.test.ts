import { describe, expect, it } from "vitest";
import {
  accountBalanceSummary,
  accountCommissionSummary,
  accountExpensesByCategory,
  accountLedgerTotals,
  accountYieldSummary,
  buildAccountLedgerEntries,
  isLedgerEntryIn,
} from "@/lib/account-ledger";
import type { CashMovementRow } from "@/lib/cash";
import type { AccountTransferRow } from "@/lib/account-transfers-queries";
import type { CashCountItem } from "@/lib/cash-count-queries";

const at = (iso: string) => new Date(iso);

function movement(id: string, type: "income" | "expense", amount: number, createdAt: Date): CashMovementRow {
  return { id, type, amount, currency: "ars", createdAt } as CashMovementRow;
}

function transfer(
  id: string,
  from: string | null,
  to: string | null,
  amounts: Partial<AccountTransferRow>,
  createdAt: Date,
): AccountTransferRow {
  return {
    id,
    fromAccountId: from,
    fromAccountName: from ?? "Caja fuerte",
    fromAmount: 0,
    fromCurrency: "ars",
    toAccountId: to,
    toAccountName: to ?? "Caja fuerte",
    toAmount: 0,
    toCurrency: "ars",
    description: "",
    createdByName: "QA",
    createdAt,
    masked: false,
    ...amounts,
  };
}

describe("buildAccountLedgerEntries", () => {
  it("mezcla movimientos y traspasos por fecha, más reciente primero, con el sentido desde la cuenta", () => {
    const entries = buildAccountLedgerEntries(
      [movement("m1", "income", 1000, at("2026-11-01T12:00:00Z"))],
      [
        transfer("t1", "a", "b", { fromAmount: 300, toAmount: 300 }, at("2026-11-03T12:00:00Z")),
        transfer("t2", "b", "a", { fromAmount: 50, toAmount: 50 }, at("2026-11-02T12:00:00Z")),
      ],
      ["a"],
    );
    expect(entries.map((e) => (e.kind === "movement" ? e.movement.id : e.kind === "transfer" ? `${e.transfer.id}:${e.direction}` : ""))).toEqual([
      "t1:out",
      "t2:in",
      "m1",
    ]);
  });

  it("un traspaso entre la cuenta y una subcuenta aparece de los dos lados", () => {
    const entries = buildAccountLedgerEntries(
      [],
      [transfer("t", "a", "a2", { fromAmount: 10, toAmount: 10 }, at("2026-11-01T12:00:00Z"))],
      ["a", "a2"],
    );
    expect(entries.map((e) => (e.kind === "transfer" ? e.direction : ""))).toEqual(["out", "in"]);
  });

  it("un cheque diferido va en su fecha de cobro y no aparece mientras esté pendiente (v205)", () => {
    const check = (id: string, debit: string) =>
      ({ ...movement(id, "expense", 500, at("2026-12-01T12:00:00Z")), isCheck: true, debitDate: at(debit) }) as CashMovementRow;
    const entries = buildAccountLedgerEntries(
      [check("debitado", "2026-12-11T03:00:00Z"), check("pendiente", "2026-12-20T03:00:00Z"), movement("m", "income", 1, at("2026-12-05T12:00:00Z"))],
      [],
      ["a"],
      [],
      [],
      at("2026-12-13T13:00:00Z"),
    );
    expect(entries.map((e) => (e.kind === "movement" ? [e.movement.id, e.createdAt.toISOString()] : null))).toEqual([
      ["debitado", "2026-12-11T03:00:00.000Z"],
      ["m", "2026-12-05T12:00:00.000Z"],
    ]);
  });
});

describe("accountLedgerTotals", () => {
  it("suma traspasos con el monto del lado de la cuenta (cambio de moneda incluido) e ignora el lado BTC", () => {
    const entries = buildAccountLedgerEntries(
      [movement("m1", "income", 1000, at("2026-11-01T12:00:00Z")), movement("m2", "expense", 200, at("2026-11-02T12:00:00Z"))],
      [
        // Sale de la cuenta: $ 120.000 → US$ 100 en otra.
        transfer("t1", "a", "b", { fromAmount: 120000, fromCurrency: "ars", toAmount: 100, toCurrency: "usd" }, at("2026-11-03T12:00:00Z")),
        // Entra a la cuenta: venta de BTC.
        transfer("t2", "btc", "a", { fromAmount: 0.1, fromCurrency: "btc", toAmount: 10000, toCurrency: "usd" }, at("2026-11-04T12:00:00Z")),
      ],
      ["a"],
    );
    expect(accountLedgerTotals(entries)).toEqual({
      income: { ars: 1000, usd: 10000 },
      expense: { ars: 120200, usd: 0 },
    });
  });
});

function count(id: string, adjustment: { ars: number; usd: number }, createdAt: Date, voided = false): CashCountItem {
  return {
    id,
    createdAt,
    adjustment,
    adjustedAt: createdAt,
    adjustmentVoidedAt: voided ? createdAt : null,
  } as CashCountItem;
}

describe("ajustes de arqueo en el historial de la cuenta", () => {
  it("una línea por moneda ajustada: la pérdida va con los egresos, el sobrante con los ingresos; los anulados no", () => {
    const entries = buildAccountLedgerEntries(
      [movement("m1", "income", 1000, at("2026-11-01T12:00:00Z"))],
      [],
      ["a"],
      [
        count("c1", { ars: -10000, usd: 20 }, at("2026-11-05T12:00:00Z")),
        count("c2", { ars: -999, usd: 0 }, at("2026-11-06T12:00:00Z"), true),
        { ...count("c3", { ars: 0, usd: 0 }, at("2026-11-07T12:00:00Z")), adjustedAt: null },
      ],
    );
    expect(entries.map((e) => (e.kind === "adjustment" ? `${e.count.id}:${e.currency}:${isLedgerEntryIn(e)}` : e.kind))).toEqual([
      "c1:ars:false",
      "c1:usd:true",
      "movement",
    ]);
    expect(accountLedgerTotals(entries)).toEqual({
      income: { ars: 1000, usd: 20 },
      expense: { ars: 10000, usd: 0 },
    });
  });
});

describe("rendimientos de fondos en el historial (v159)", () => {
  const fm = (id: string, type: "deposit" | "withdrawal" | "yield", amount: number, createdAt: Date) => ({
    id,
    type,
    amount,
    reportedBalance: null,
    currency: "ars" as const,
    note: null,
    createdByName: "QA",
    apiTokenName: null,
    createdAt,
  });

  it("solo los rendimientos son líneas: la ganancia va a Ingresos y la pérdida a Egresos, y entran en el mes", () => {
    const entries = buildAccountLedgerEntries(
      [movement("m1", "income", 1000, at("2026-11-01T12:00:00Z"))],
      [],
      ["a"],
      [],
      [
        fm("d", "deposit", 500, at("2026-11-02T12:00:00Z")),
        fm("y1", "yield", 40, at("2026-11-03T12:00:00Z")),
        fm("y2", "yield", -15, at("2026-11-04T12:00:00Z")),
      ],
    );
    expect(entries.map((e) => (e.kind === "fundYield" ? e.fundMovement.id : e.kind))).toEqual(["y2", "y1", "movement"]);
    expect(entries.filter(isLedgerEntryIn).map((e) => e.kind)).toEqual(["fundYield", "movement"]);
    expect(accountLedgerTotals(entries)).toEqual({ income: { ars: 1040, usd: 0 }, expense: { ars: 15, usd: 0 } });
  });
});

describe("accountBalanceSummary (pestaña Balances)", () => {
  it("separa ingresos, egresos, rendimientos, traspasos netos y ajustes; el balance da lo mismo que el mes", () => {
    const yieldRow = (id: string, amount: number, createdAt: Date) => ({
      id,
      type: "yield" as const,
      amount,
      reportedBalance: null,
      currency: "ars" as const,
      note: null,
      createdByName: "QA",
      apiTokenName: null,
      createdAt,
    });
    const entries = buildAccountLedgerEntries(
      [movement("m1", "income", 1000, at("2026-11-01T12:00:00Z")), movement("m2", "expense", 200.1, at("2026-11-02T12:00:00Z"))],
      [
        transfer("t1", "a", "b", { fromAmount: 300, toAmount: 300 }, at("2026-11-03T12:00:00Z")),
        transfer("t2", "b", "a", { fromAmount: 50, toAmount: 50 }, at("2026-11-04T12:00:00Z")),
        transfer("t3", "btc", "a", { fromAmount: 0.1, fromCurrency: "btc", toAmount: 100, toCurrency: "usd" }, at("2026-11-05T12:00:00Z")),
      ],
      ["a"],
      [count("c1", { ars: -10, usd: 0 }, at("2026-11-06T12:00:00Z"))],
      [yieldRow("y1", 40.2, at("2026-11-07T12:00:00Z")), yieldRow("y2", -15, at("2026-11-08T12:00:00Z"))],
    );
    const s = accountBalanceSummary(entries);
    expect(s).toEqual({
      income: { ars: 1000, usd: 0 },
      expense: { ars: 200.1, usd: 0 },
      yields: { ars: 25.2, usd: 0 },
      transfers: { ars: -250, usd: 100 },
      adjustments: { ars: -10, usd: 0 },
      balance: { ars: 565.1, usd: 100 },
    });
    const t = accountLedgerTotals(entries);
    expect(s.balance.ars).toBeCloseTo(t.income.ars - t.expense.ars);
    expect(s.balance.usd).toBeCloseTo(t.income.usd - t.expense.usd);
  });

  it("sin líneas, todo en cero", () => {
    const zero = { ars: 0, usd: 0 };
    expect(accountBalanceSummary([])).toEqual({
      income: zero,
      expense: zero,
      yields: zero,
      transfers: zero,
      adjustments: zero,
      balance: zero,
    });
  });
});

describe("pestañas Comisiones, Rendimientos y Por categoría (v196)", () => {
  const exp = (id: string, amount: number, extra: Partial<CashMovementRow>, iso: string): CashMovementRow =>
    ({ ...movement(id, "expense", amount, at(iso)), categoryId: null, categoryName: null, isCommission: false, ...extra }) as CashMovementRow;
  const yieldRow = (id: string, amount: number, iso: string) => ({
    id,
    type: "yield" as const,
    amount,
    reportedBalance: null,
    currency: "ars" as const,
    note: null,
    createdByName: "QA",
    apiTokenName: null,
    createdAt: at(iso),
  });

  const entries = buildAccountLedgerEntries(
    [
      movement("i1", "income", 100000, at("2026-11-02T15:00:00Z")),
      exp("c-auto", 600, { isCommission: true, categoryId: "com", categoryName: "Comisiones" }, "2026-11-03T15:00:00Z"),
      exp("c-manual", 1500, { categoryId: "com", categoryName: "Comisiones" }, "2026-11-04T15:00:00Z"),
      exp("e1", 20000, { categoryId: "ops", categoryName: "Operativo" }, "2026-11-05T15:00:00Z"),
      exp("e2", 5000, { categoryId: "ops", categoryName: "Operativo" }, "2026-12-01T15:00:00Z"),
      exp("e3", 700, {}, "2026-12-02T15:00:00Z"),
      exp("e4", 30, { currency: "usd", categoryId: "ops", categoryName: "Operativo" }, "2026-12-03T15:00:00Z"),
    ],
    [],
    ["a"],
    [],
    [yieldRow("y1", 3000.5, "2026-11-30T20:00:00Z"), yieldRow("y2", -200, "2026-12-10T20:00:00Z"), yieldRow("y3", 1000, "2026-12-11T20:00:00Z")],
  );

  it("comisiones: automáticas por la marca, a mano por categoría de comisiones (por id), y su peso sobre lo ingresado", () => {
    const s = accountCommissionSummary(entries, ["com"]);
    expect(s.automatic).toEqual({ ars: 600, usd: 0 });
    expect(s.manual).toEqual({ ars: 1500, usd: 0 });
    expect(s.total).toEqual({ ars: 2100, usd: 0 });
    expect(s.incomeShare).toBeCloseTo(0.021);
    expect(s.movements.map((m) => m.id).sort()).toEqual(["c-auto", "c-manual"]);
    // Sin categorías de comisiones, solo las automáticas; sin ingresos, sin porcentaje.
    expect(accountCommissionSummary(entries, []).total).toEqual({ ars: 600, usd: 0 });
    expect(accountCommissionSummary(entries.filter((e) => e.kind !== "movement" || e.movement.type !== "income"), ["com"]).incomeShare).toBeNull();
  });

  it("rendimientos: ganancias, pérdidas en positivo, neto y neto por mes", () => {
    const s = accountYieldSummary(entries);
    expect(s.gains).toEqual({ ars: 4000.5, usd: 0 });
    expect(s.losses).toEqual({ ars: 200, usd: 0 });
    expect(s.net).toEqual({ ars: 3800.5, usd: 0 });
    expect(s.byMonth).toEqual([
      { key: "2026-12", net: { ars: 800, usd: 0 } },
      { key: "2026-11", net: { ars: 3000.5, usd: 0 } },
    ]);
    expect(s.rows.map((r) => r.id)).toEqual(["y3", "y2", "y1"]);
  });

  it("por categoría: egresos agrupados, sin categoría aparte, por moneda y de mayor a menor", () => {
    const s = accountExpensesByCategory(entries);
    expect(s.ars.map((r) => [r.name, r.total, r.movements.length])).toEqual([
      ["Operativo", 25000, 2],
      ["Comisiones", 2100, 2],
      ["Sin categoría", 700, 1],
    ]);
    expect(s.usd.map((r) => [r.name, r.total])).toEqual([["Operativo", 30]]);
  });

  it("por categoría: sin el nombre congelado, usa el de la categoría actual", () => {
    const sinNombre = buildAccountLedgerEntries([exp("x", 10, { categoryId: "ops" }, "2026-12-01T15:00:00Z")], [], ["a"]);
    expect(accountExpensesByCategory(sinNombre, new Map([["ops", "Operativo"]])).ars[0].name).toBe("Operativo");
    expect(accountExpensesByCategory(sinNombre).ars[0].name).toBe("Categoría sin nombre");
  });
});
