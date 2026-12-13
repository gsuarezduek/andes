import { describe, expect, it } from "vitest";
import {
  balanceDate,
  checkStatus,
  debitDateFromKey,
  groupChecksByWeek,
  installmentDescription,
  isDebited,
  monthlyDebitKeys,
  resolveDebitDate,
  validateCheckInstallments,
  weekLabel,
  weekStartKey,
} from "@/lib/deferred-check";
import { formatDateInput, formatDateTimeInput } from "@/lib/datetime";

// 13/12/2026 10:00 en Mendoza (UTC-3). Domingo.
const now = new Date("2026-12-13T13:00:00Z");
const issue = new Date("2026-12-10T15:00:00Z");

describe("debitDateFromKey", () => {
  it("guarda el comienzo del día en Mendoza", () => {
    expect(formatDateTimeInput(debitDateFromKey("2026-12-15"))).toBe("2026-12-15T00:00");
    expect(debitDateFromKey("2026-12-15").toISOString()).toBe("2026-12-15T03:00:00.000Z");
  });
});

describe("resolveDebitDate", () => {
  it("acepta una fecha futura y la de emisión", () => {
    const r = resolveDebitDate("2027-01-20", issue);
    expect(r.ok && formatDateInput(r.debitDate)).toBe("2027-01-20");
    expect(resolveDebitDate("2026-12-10", issue).ok).toBe(true);
  });

  it("rechaza vacía, inválida, anterior a la emisión o más de dos años después", () => {
    expect(resolveDebitDate("", issue)).toEqual({ ok: false, error: "Falta la fecha de cobro del cheque." });
    expect(resolveDebitDate("2026-02-30", issue).ok).toBe(false);
    expect(resolveDebitDate("2026-12-09", issue)).toEqual({
      ok: false,
      error: "La fecha de cobro no puede ser anterior a la de emisión.",
    });
    expect(resolveDebitDate("2028-12-10", issue).ok).toBe(true);
    expect(resolveDebitDate("2028-12-11", issue).ok).toBe(false);
  });

  it("marcar debitado pide hoy o antes", () => {
    expect(resolveDebitDate("2026-12-13", issue, { realDebit: true, now }).ok).toBe(true);
    expect(resolveDebitDate("2026-12-14", issue, { realDebit: true, now }).ok).toBe(false);
  });
});

describe("estado y fecha de saldo", () => {
  const pending = { debitDate: debitDateFromKey("2026-12-14"), checkVoidedAt: null, createdAt: issue };
  const today = { debitDate: debitDateFromKey("2026-12-13"), checkVoidedAt: null, createdAt: issue };

  it("pendiente hasta el día de cobro; ese día ya está debitado", () => {
    expect(checkStatus(pending, now)).toBe("pending");
    expect(isDebited(pending, now)).toBe(false);
    expect(checkStatus(today, now)).toBe("debited");
    expect(isDebited(today, now)).toBe(true);
    expect(checkStatus({ ...pending, checkVoidedAt: now }, now)).toBe("voided");
  });

  it("un movimiento sin fecha de cobro cuenta en su fecha, como siempre", () => {
    const plain = { debitDate: null, createdAt: issue };
    expect(isDebited(plain, now)).toBe(true);
    expect(balanceDate(plain)).toBe(issue);
    expect(balanceDate(pending)).toBe(pending.debitDate);
  });
});

describe("semanas de cobro", () => {
  it("lunes a domingo", () => {
    expect(weekStartKey("2026-12-13")).toBe("2026-12-07"); // domingo
    expect(weekStartKey("2026-12-14")).toBe("2026-12-14"); // lunes
    expect(weekStartKey("2027-01-01")).toBe("2026-12-28"); // viernes, cruza el año
  });

  it("agrupa en orden, con el total por moneda", () => {
    const checks = [
      { debitDate: debitDateFromKey("2026-12-14"), currency: "ars" as const, amount: 100 },
      { debitDate: debitDateFromKey("2026-12-20"), currency: "ars" as const, amount: 50.5 },
      { debitDate: debitDateFromKey("2026-12-20"), currency: "usd" as const, amount: 10 },
      { debitDate: debitDateFromKey("2026-12-21"), currency: "ars" as const, amount: 7 },
    ];
    const weeks = groupChecksByWeek(checks, (c) => c.amount);
    expect(weeks.map((w) => [w.start, w.end, w.items.length, w.total])).toEqual([
      ["2026-12-14", "2026-12-20", 3, { ars: 150.5, usd: 10 }],
      ["2026-12-21", "2026-12-27", 1, { ars: 7, usd: 0 }],
    ]);
    expect(weekLabel(weeks[0])).toBe("14/12 al 20/12");
  });
});

describe("varios cheques (cuotas)", () => {
  it("fechas mensuales, con el último día si el mes es más corto", () => {
    expect(monthlyDebitKeys("2027-01-31", 4)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(monthlyDebitKeys("2026-11-10", 3)).toEqual(["2026-11-10", "2026-12-10", "2027-01-10"]);
    expect(monthlyDebitKeys("", 3)).toEqual([]);
  });

  it("valida todas antes de cargar ninguna", () => {
    const ok = validateCheckInstallments(
      [
        { amount: 1000, debitDateKey: "2027-01-10" },
        { amount: 1000, debitDateKey: "2027-02-10", number: "123" },
      ],
      issue,
    );
    expect(ok.ok && ok.debitDates.map(formatDateInput)).toEqual(["2027-01-10", "2027-02-10"]);
    expect(validateCheckInstallments([{ amount: 1, debitDateKey: "2027-01-10" }], issue).ok).toBe(false);
    expect(
      validateCheckInstallments(
        [
          { amount: 1000, debitDateKey: "2027-01-10" },
          { amount: 0, debitDateKey: "2027-02-10" },
        ],
        issue,
      ),
    ).toEqual({ ok: false, error: "Cheque 2: falta el monto." });
    expect(
      validateCheckInstallments(
        [
          { amount: 1000, debitDateKey: "2026-12-01" },
          { amount: 1000, debitDateKey: "2027-02-10" },
        ],
        issue,
      ),
    ).toEqual({ ok: false, error: "Cheque 1: La fecha de cobro no puede ser anterior a la de emisión." });
  });

  it("detalle de cada cuota", () => {
    expect(installmentDescription("Seguro Triunfo", 2, 7)).toBe("Seguro Triunfo (cuota 3/7)");
  });
});
