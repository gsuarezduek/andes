import { describe, expect, it } from "vitest";
import { fundBalance, fundBalanceAtMonthEnd, fundYield, type FundMovementAmount } from "@/lib/investment-funds";

// Mediodía Mendoza explícito (offset -03:00) para no depender de la hora del
// sistema ni cruzar de mes por la conversión a hora local (ver
// `provider-ledger-grouping.test.ts`, mismo patrón).
function m(partial: Partial<Omit<FundMovementAmount, "createdAt">> & { createdAtMendoza: string }): FundMovementAmount {
  const { createdAtMendoza, ...rest } = partial;
  return {
    type: "deposit",
    amount: 0,
    currency: "ars",
    ...rest,
    createdAt: new Date(`${createdAtMendoza}T12:00:00-03:00`),
  };
}

describe("fundBalance", () => {
  it("suma depósitos y resta retiros, por moneda", () => {
    const totals = fundBalance([
      m({ type: "deposit", amount: 1000, currency: "ars", createdAtMendoza: "2026-01-05" }),
      m({ type: "withdrawal", amount: 300, currency: "ars", createdAtMendoza: "2026-01-10" }),
      m({ type: "deposit", amount: 100, currency: "usd", createdAtMendoza: "2026-01-15" }),
    ]);
    expect(totals).toEqual({ ars: 700, usd: 100 });
  });

  it("sin movimientos da 0", () => {
    expect(fundBalance([])).toEqual({ ars: 0, usd: 0 });
  });
});

describe("fundBalanceAtMonthEnd", () => {
  const movements = [
    m({ type: "deposit", amount: 1000, currency: "ars", createdAtMendoza: "2026-07-10" }),
    m({ type: "deposit", amount: 500, currency: "ars", createdAtMendoza: "2026-08-05" }),
    m({ type: "withdrawal", amount: 200, currency: "ars", createdAtMendoza: "2026-09-01" }),
  ];

  it("solo cuenta movimientos hasta el fin de ese mes", () => {
    expect(fundBalanceAtMonthEnd(movements, "2026-07")).toEqual({ ars: 1000, usd: 0 });
    expect(fundBalanceAtMonthEnd(movements, "2026-08")).toEqual({ ars: 1500, usd: 0 });
    expect(fundBalanceAtMonthEnd(movements, "2026-09")).toEqual({ ars: 1300, usd: 0 });
  });

  it("un mes anterior al primer movimiento da 0", () => {
    expect(fundBalanceAtMonthEnd(movements, "2026-06")).toEqual({ ars: 0, usd: 0 });
  });
});

describe("rendimientos (v159)", () => {
  it("un rendimiento suma al fondo y una pérdida resta", () => {
    const totals = fundBalance([
      m({ type: "deposit", amount: 1000, currency: "ars", createdAtMendoza: "2026-01-05" }),
      m({ type: "yield", amount: 35.5, currency: "ars", createdAtMendoza: "2026-01-31" }),
      m({ type: "deposit", amount: 100, currency: "usd", createdAtMendoza: "2026-02-01" }),
      m({ type: "yield", amount: -2, currency: "usd", createdAtMendoza: "2026-02-28" }),
    ]);
    expect(totals).toEqual({ ars: 1035.5, usd: 98 });
  });

  it("entra en el saldo a fin de mes del mes en que se cargó", () => {
    const movements = [
      m({ type: "deposit", amount: 1000, currency: "ars", createdAtMendoza: "2026-07-10" }),
      m({ type: "yield", amount: 40, currency: "ars", createdAtMendoza: "2026-08-01" }),
    ];
    expect(fundBalanceAtMonthEnd(movements, "2026-07")).toEqual({ ars: 1000, usd: 0 });
    expect(fundBalanceAtMonthEnd(movements, "2026-08")).toEqual({ ars: 1040, usd: 0 });
  });

  it("fundYield = saldo real − registrado, en centavos", () => {
    expect(fundYield(1000, 1035.456)).toBe(35.46);
    expect(fundYield(1000, 990)).toBe(-10);
    expect(fundYield(0.1 + 0.2, 0.3)).toBe(0);
  });
});
