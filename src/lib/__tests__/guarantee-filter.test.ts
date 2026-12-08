import { describe, expect, it } from "vitest";
import {
  guaranteeCsvRows,
  guaranteeExportQuery,
  isGuaranteeInPeriod,
  parseGuaranteeExportQuery,
  summarizeGuarantees,
  type GuaranteeCsvSource,
} from "@/lib/guarantee-filter";

function g(over: Partial<GuaranteeCsvSource> = {}): GuaranteeCsvSource {
  return {
    createdAt: new Date("2026-11-10T15:00:00Z"),
    guaranteeResolvedAt: null,
    amount: 100000,
    currency: "ars",
    guaranteeChargedAmount: null,
    guaranteeReturnedAmount: null,
    description: "Garantía — Juan Pérez",
    paymentMethodName: "Efectivo",
    paymentMethodNote: null,
    rentalClientName: "Juan Pérez",
    rentalBookingId: "1234",
    roomBookingLabel: null,
    guaranteeResolvedByName: null,
    createdByName: "Ana",
    ...over,
  };
}

describe("isGuaranteeInPeriod", () => {
  const resolved = g({ guaranteeResolvedAt: new Date("2026-12-02T15:00:00Z") });

  it("todo el historial incluye todo", () => {
    expect(isGuaranteeInPeriod(g(), { kind: "all" }, "resolved")).toBe(true);
  });

  it("por fecha de toma o de resolución", () => {
    expect(isGuaranteeInPeriod(resolved, { kind: "month", month: "2026-11" }, "taken")).toBe(true);
    expect(isGuaranteeInPeriod(resolved, { kind: "month", month: "2026-11" }, "resolved")).toBe(false);
    expect(isGuaranteeInPeriod(resolved, { kind: "month", month: "2026-12" }, "resolved")).toBe(true);
  });

  it("una activa no entra por fecha de resolución", () => {
    expect(isGuaranteeInPeriod(g(), { kind: "range", from: "2026-01-01", to: "" }, "resolved")).toBe(false);
  });

  it("usa el día de Mendoza (23:30 del 30/11 no es diciembre)", () => {
    const late = g({ createdAt: new Date("2026-12-01T02:30:00Z") });
    expect(isGuaranteeInPeriod(late, { kind: "range", from: "2026-11-30", to: "2026-11-30" }, "taken")).toBe(true);
  });
});

describe("summarizeGuarantees", () => {
  it("separa monedas y suma cobrado/devuelto", () => {
    const s = summarizeGuarantees([
      g({ guaranteeResolvedAt: new Date(), guaranteeChargedAmount: 3000, guaranteeReturnedAmount: 97000 }),
      g({ amount: 200, currency: "usd" }),
    ]);
    expect(s).toEqual({
      count: 2,
      taken: { ars: 100000, usd: 200 },
      charged: { ars: 3000, usd: 0 },
      returned: { ars: 97000, usd: 0 },
    });
  });
});

describe("guaranteeExportQuery / parseGuaranteeExportQuery", () => {
  it("todo → sin parámetros", () => {
    expect(guaranteeExportQuery({ kind: "all" }, "resolved")).toBe("");
    expect(parseGuaranteeExportQuery(new URLSearchParams())).toEqual({ period: { kind: "all" }, basis: "taken" });
  });

  it("un mes viaja como rango y vuelve igual", () => {
    const qs = guaranteeExportQuery({ kind: "month", month: "2026-11" }, "resolved");
    expect(qs).toBe("?from=2026-11-01&to=2026-11-30&basis=resolved");
    expect(parseGuaranteeExportQuery(new URLSearchParams(qs))).toEqual({
      period: { kind: "range", from: "2026-11-01", to: "2026-11-30" },
      basis: "resolved",
    });
  });

  it("descarta fechas mal formadas", () => {
    expect(parseGuaranteeExportQuery(new URLSearchParams("from=ayer&to=2026-12-01"))).toEqual({
      period: { kind: "range", from: "", to: "2026-12-01" },
      basis: "taken",
    });
  });
});

describe("guaranteeCsvRows", () => {
  it("activa sin datos de resolución; resuelta con cobrado/devuelto", () => {
    const rows = guaranteeCsvRows([
      g(),
      g({
        createdAt: new Date("2026-11-20T15:00:00Z"),
        guaranteeResolvedAt: new Date("2026-11-22T15:00:00Z"),
        guaranteeChargedAmount: 0,
        guaranteeReturnedAmount: 100000,
        guaranteeResolvedByName: "Luis",
        paymentMethodNote: "caja chica",
      }),
    ]);
    expect(rows[0]).toEqual([
      "20/11/2026, 12:00",
      "Garantía — Juan Pérez",
      "Juan Pérez",
      "1234",
      "Efectivo (caja chica)",
      "ARS",
      100000,
      "Resuelta",
      "22/11/2026, 12:00",
      0,
      100000,
      "Luis",
      "Ana",
    ]);
    expect(rows[1].slice(7, 11)).toEqual(["Activa", "", "", ""]);
  });
});
