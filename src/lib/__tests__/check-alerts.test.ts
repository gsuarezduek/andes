import { describe, expect, it } from "vitest";
import {
  alertsDueOn,
  buildCheckAlert,
  formatTotals,
  isBusinessDay,
  parseTaskAlertKey,
  previousBusinessDay,
  taskAlertKey,
  totalsOf,
  type AlertCheck,
} from "@/lib/check-alerts";

// Enero 2027: el 1 es viernes, así que el 8 es viernes, el 9 sábado y el 11 lunes.
const none = new Set<string>();

const check = (over: Partial<AlertCheck> = {}): AlertCheck => ({
  checkNumber: "1001",
  amount: 500_000,
  commission: null,
  currency: "ars",
  accountName: "Galicia",
  recipientName: "Seguros Triunfo",
  categoryName: "Seguros",
  description: "Seguro flota (cuota 1/6)",
  confirmed: false,
  ...over,
});

describe("días hábiles", () => {
  it("sábado, domingo y los días especiales no son hábiles", () => {
    expect(isBusinessDay("2027-01-08", none)).toBe(true);
    expect(isBusinessDay("2027-01-09", none)).toBe(false);
    expect(isBusinessDay("2027-01-10", none)).toBe(false);
    expect(isBusinessDay("2027-01-11", new Set(["2027-01-11"]))).toBe(false);
  });

  it("el día hábil anterior saltea fin de semana y feriados", () => {
    expect(previousBusinessDay("2027-01-11", none)).toBe("2027-01-08");
    expect(previousBusinessDay("2027-01-11", new Set(["2027-01-08"]))).toBe("2027-01-07");
  });
});

describe("alertsDueOn", () => {
  it("un miércoles: el aviso del día y el preventivo del viernes", () => {
    expect(alertsDueOn("2027-01-06", none)).toEqual([
      { kind: "day", dateKey: "2027-01-06" },
      { kind: "soon", dateKey: "2027-01-08" },
    ]);
  });

  it("un viernes avisa también el sábado y el domingo; el preventivo del domingo lo cubre ese aviso", () => {
    expect(alertsDueOn("2027-01-08", none)).toEqual([
      { kind: "day", dateKey: "2027-01-08" },
      { kind: "prev", dateKey: "2027-01-09" },
      { kind: "prev", dateKey: "2027-01-10" },
    ]);
  });

  it("con el lunes feriado, el viernes avisa hasta el lunes", () => {
    const kinds = alertsDueOn("2027-01-08", new Set(["2027-01-11"]));
    expect(kinds.filter((k) => k.kind === "prev").map((k) => k.dateKey)).toEqual(["2027-01-09", "2027-01-10", "2027-01-11"]);
  });

  it("un sábado: el aviso del día y el preventivo del lunes, sin avisos de día hábil anterior", () => {
    expect(alertsDueOn("2027-01-09", none)).toEqual([
      { kind: "day", dateKey: "2027-01-09" },
      { kind: "soon", dateKey: "2027-01-11" },
    ]);
  });
});

describe("totales", () => {
  it("suma la comisión y nunca mezcla pesos con dólares", () => {
    const t = totalsOf([check({ commission: 3000 }), check({ amount: 1200, currency: "usd" })]);
    expect(t).toEqual({ ars: 503_000, usd: 1200 });
    expect(formatTotals(t)).toMatch(/^\$\s?503\.000 \+ US\$\s?1\.200$/);
  });
});

describe("buildCheckAlert", () => {
  it("sin cheques no hay aviso", () => {
    expect(buildCheckAlert("day", "2027-01-08", [])).toBeNull();
  });

  it("aviso del día: título con total y cantidad, una línea por cheque y total por cuenta", () => {
    const a = buildCheckAlert("day", "2027-01-08", [
      check(),
      check({ checkNumber: "1002", amount: 250_000, accountName: "Macro", commission: 1500 }),
    ])!;
    expect(a.title).toMatch(/^Hoy se debitan cheques: \$\s?751\.500 \(2 cheques\)$/);
    expect(a.details).toContain("Fecha de cobro: Viernes 8 de enero de 2027");
    expect(a.details).toContain("N° 1001");
    expect(a.details).toContain("Cuenta: Galicia · Para: Seguros Triunfo · Categoría: Seguros · Seguro flota (cuota 1/6)");
    expect(a.details).toMatch(/• Macro: \$\s?251\.500/);
    expect(a.details).toContain("Tené ese saldo en la cuenta antes de que el banco debite.");
  });

  it("preventivo y día hábil anterior", () => {
    expect(buildCheckAlert("soon", "2027-01-08", [check()])!.title).toMatch(/^En 2 días se debitan \$\s?500\.000 en cheques \(1 cheque\)$/);
    expect(buildCheckAlert("prev", "2027-01-09", [check()])!.title).toMatch(/^El sábado 9 de enero se debitan cheques: /);
  });
});

describe("claves", () => {
  it("ida y vuelta", () => {
    expect(parseTaskAlertKey(taskAlertKey("prev", "2027-01-09", "fin"))).toEqual({ kind: "prev", dateKey: "2027-01-09", scope: "fin" });
    expect(parseTaskAlertKey("otra-cosa")).toBeNull();
  });
});
