import { describe, it, expect } from "vitest";
import { BALANCE_MOVEMENT_WHERE, countsInAccountBalance } from "@/lib/guarantee-balance";

type Row = { type: "income" | "expense"; amount: number; accountId: string; isGuarantee: boolean; guaranteeSourceId: string | null };

/** Saldo de una cuenta con la regla de Saldos: ingresos − egresos, sin lo que `countsInAccountBalance` descarta. */
function balanceOf(rows: Row[], accountId: string): number {
  return rows
    .filter((r) => r.accountId === accountId && countsInAccountBalance(r))
    .reduce((sum, r) => sum + (r.type === "income" ? r.amount : -r.amount), 0);
}

describe("countsInAccountBalance (v199)", () => {
  it("Devolver parcial: la garantía aporta solo lo retenido (JP Torres)", () => {
    const rows: Row[] = [
      { type: "income", amount: 600_000, accountId: "mp", isGuarantee: true, guaranteeSourceId: null },
      { type: "expense", amount: 570_000, accountId: "mp", isGuarantee: true, guaranteeSourceId: "g1" },
      { type: "income", amount: 30_000, accountId: "mp", isGuarantee: false, guaranteeSourceId: "g1" },
    ];
    expect(balanceOf(rows, "mp")).toBe(30_000);
  });

  it("Cobrar con resto devuelto desde otra cuenta: cada cuenta refleja la plata que entró o salió", () => {
    const rows: Row[] = [
      { type: "income", amount: 100_000, accountId: "mp", isGuarantee: true, guaranteeSourceId: null },
      { type: "income", amount: 40_000, accountId: "mp", isGuarantee: false, guaranteeSourceId: "g1" },
      { type: "expense", amount: 60_000, accountId: "cash", isGuarantee: true, guaranteeSourceId: "g1" },
    ];
    expect(balanceOf(rows, "mp")).toBe(100_000);
    expect(balanceOf(rows, "cash")).toBe(-60_000);
    expect(balanceOf(rows, "mp") + balanceOf(rows, "cash")).toBe(40_000);
  });

  it("Cobrar total: queda la toma completa, una sola vez", () => {
    const rows: Row[] = [
      { type: "income", amount: 50_000, accountId: "bbva", isGuarantee: true, guaranteeSourceId: null },
      { type: "income", amount: 50_000, accountId: "bbva", isGuarantee: false, guaranteeSourceId: "g1" },
    ];
    expect(balanceOf(rows, "bbva")).toBe(50_000);
  });

  it("una garantía activa suma completa y los demás movimientos no cambian", () => {
    const rows: Row[] = [
      { type: "income", amount: 80_000, accountId: "mp", isGuarantee: true, guaranteeSourceId: null },
      { type: "income", amount: 10_000, accountId: "mp", isGuarantee: false, guaranteeSourceId: null },
      { type: "expense", amount: 3_000, accountId: "mp", isGuarantee: false, guaranteeSourceId: null },
    ];
    expect(balanceOf(rows, "mp")).toBe(87_000);
  });

  it("el filtro de Prisma descarta exactamente los ingresos derivados de una garantía", () => {
    expect(BALANCE_MOVEMENT_WHERE).toEqual({ NOT: { type: "income", guaranteeSourceId: { not: null } } });
  });
});
