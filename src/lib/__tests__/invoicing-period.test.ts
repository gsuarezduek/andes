import { describe, expect, it } from "vitest";
import {
  incomeDayKey,
  initialInvoicingRange,
  invoiceLogDayKey,
  invoicingMonthLabel,
  invoicingMonthOptions,
  isInInvoicingPeriod,
  summarizeInvoicing,
} from "@/lib/invoicing-period";

describe("incomeDayKey", () => {
  it("usa el día en hora de Mendoza", () => {
    // 1/11 01:00 UTC = 31/10 22:00 en Mendoza
    expect(incomeDayKey({ createdAt: new Date("2026-11-01T01:00:00Z") })).toBe("2026-10-31");
    expect(incomeDayKey({ createdAt: new Date("2026-11-01T04:00:00Z") })).toBe("2026-11-01");
  });
});

describe("invoiceLogDayKey", () => {
  it("toma la fecha pura sin correr por zona horaria", () => {
    expect(invoiceLogDayKey({ date: new Date("2026-11-01T00:00:00Z") })).toBe("2026-11-01");
  });
});

describe("isInInvoicingPeriod", () => {
  const range = (from: string, to: string) => ({ kind: "range" as const, from, to });

  it("Total incluye todo y Por mes solo ese mes", () => {
    expect(isInInvoicingPeriod("2020-01-01", { kind: "all" })).toBe(true);
    expect(isInInvoicingPeriod("2026-11-30", { kind: "month", month: "2026-11" })).toBe(true);
    expect(isInInvoicingPeriod("2026-12-01", { kind: "month", month: "2026-11" })).toBe(false);
  });

  it("el rango incluye los dos extremos y puede cruzar de mes", () => {
    const r = range("2026-10-28", "2026-11-03");
    expect(["2026-10-27", "2026-10-28", "2026-11-03", "2026-11-04"].map((d) => isInInvoicingPeriod(d, r))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("un solo día", () => {
    expect(isInInvoicingPeriod("2026-11-03", range("2026-11-03", "2026-11-03"))).toBe(true);
  });

  it("un extremo vacío no limita de ese lado", () => {
    expect(isInInvoicingPeriod("2020-01-01", range("", "2026-11-03"))).toBe(true);
    expect(isInInvoicingPeriod("2026-11-04", range("", "2026-11-03"))).toBe(false);
    expect(isInInvoicingPeriod("2030-01-01", range("2026-11-03", ""))).toBe(true);
    expect(isInInvoicingPeriod("2026-11-02", range("2026-11-03", ""))).toBe(false);
  });

  it("con las fechas invertidas lee el rango al derecho", () => {
    expect(isInInvoicingPeriod("2026-11-02", range("2026-11-03", "2026-11-01"))).toBe(true);
    expect(isInInvoicingPeriod("2026-11-04", range("2026-11-03", "2026-11-01"))).toBe(false);
  });
});

describe("initialInvoicingRange", () => {
  const now = new Date("2026-12-04T15:00:00Z");

  it("desde Total arranca del 1° del mes a hoy", () => {
    expect(initialInvoicingRange({ kind: "all" }, now)).toEqual({ kind: "range", from: "2026-12-01", to: "2026-12-04" });
  });

  it("desde un mes arranca con ese mes completo", () => {
    expect(initialInvoicingRange({ kind: "month", month: "2028-02" }, now)).toEqual({
      kind: "range",
      from: "2028-02-01",
      to: "2028-02-29",
    });
  });
});

describe("invoicingMonthLabel", () => {
  it("formatea mes y año", () => {
    expect(invoicingMonthLabel("2026-11")).toBe("Noviembre 2026");
    expect(invoicingMonthLabel("2025-01")).toBe("Enero 2025");
  });
});

describe("invoicingMonthOptions", () => {
  it("dedupe, ordena del más nuevo al más viejo e incluye el mes actual", () => {
    const opts = invoicingMonthOptions(["2026-09-04", "2026-10-31", "2026-09-20"], new Date("2026-11-08T15:00:00Z"));
    expect(opts.map((o) => o.key)).toEqual(["2026-11", "2026-10", "2026-09"]);
  });
});

describe("summarizeInvoicing", () => {
  it("separa pendiente y facturado por moneda y calcula el avance por cantidad", () => {
    const s = summarizeInvoicing([
      { amount: 100, currency: "ars", invoicedAt: null },
      { amount: 50, currency: "usd", invoicedAt: null },
      { amount: 200, currency: "ars", invoicedAt: new Date() },
      { amount: 300, currency: "ars", invoicedAt: new Date() },
    ]);
    expect(s.pendingTotal).toEqual({ ars: 100, usd: 50 });
    expect(s.invoicedTotal).toEqual({ ars: 500, usd: 0 });
    expect(s.pendingCount).toBe(2);
    expect(s.invoicedCount).toBe(2);
    expect(s.progressPercent).toBe(50);
  });

  it("sin ingresos no hay avance", () => {
    expect(summarizeInvoicing([]).progressPercent).toBeNull();
  });
});
