import { describe, it, expect } from "vitest";
import { dayHeading, groupMovementsByDay } from "@/lib/cash-day-groups";

// 15:00 UTC = 12:00 en Mendoza; 02:00 UTC = 23:00 del día anterior en Mendoza.
const row = (id: string, iso: string, type: "income" | "expense", amount: number, currency: "ars" | "usd" = "ars") => ({
  id,
  type,
  amount,
  currency,
  createdAt: new Date(iso),
});

describe("groupMovementsByDay", () => {
  it("agrupa por día de Mendoza, del más nuevo al más viejo", () => {
    const groups = groupMovementsByDay([
      row("a", "2026-12-10T15:00:00Z", "income", 100),
      row("b", "2026-12-12T15:00:00Z", "expense", 30),
      row("c", "2026-12-11T02:00:00Z", "income", 50), // 23:00 del 10 en Mendoza
      row("d", "2026-12-12T18:00:00Z", "income", 20),
    ]);
    expect(groups.map((g) => g.dayKey)).toEqual(["2026-12-12", "2026-12-10"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["d", "b"]);
    expect(groups[1].rows.map((r) => r.id)).toEqual(["c", "a"]);
  });
  it("suma lo que entró y salió por moneda, sin mezclarlas", () => {
    const [g] = groupMovementsByDay([
      row("a", "2026-12-12T15:00:00Z", "income", 100),
      row("b", "2026-12-12T16:00:00Z", "income", 10, "usd"),
      row("c", "2026-12-12T17:00:00Z", "expense", 40),
    ]);
    expect(g.income).toEqual({ ars: 100, usd: 10 });
    expect(g.expense).toEqual({ ars: 40, usd: 0 });
  });
  it("sin movimientos, sin grupos", () => {
    expect(groupMovementsByDay([])).toEqual([]);
  });
});

describe("dayHeading", () => {
  it("Hoy y Ayer", () => {
    expect(dayHeading("2026-12-13", "2026-12-13")).toBe("Hoy");
    expect(dayHeading("2026-12-12", "2026-12-13")).toBe("Ayer");
    expect(dayHeading("2026-12-31", "2027-01-01")).toBe("Ayer");
  });
  it("día de la semana y fecha, con el año si no es el actual", () => {
    expect(dayHeading("2026-12-10", "2026-12-13")).toBe("Jueves 10 de diciembre");
    expect(dayHeading("2025-12-10", "2026-12-13")).toBe("Miércoles 10 de diciembre de 2025");
  });
});
