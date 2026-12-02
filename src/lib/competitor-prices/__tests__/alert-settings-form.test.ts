import { describe, it, expect } from "vitest";
import { parseAlertSettingsForm } from "../alert-settings-form";

const base: Record<string, string> = {
  diffThresholdPct: "15",
  baseMode: "average",
  minCompetitorsWithPrice: "2",
  stockoutThresholdPct: "50",
  minCompetitorsQuoting: "2",
  weeklyChangePct: "20",
  dailyHour: "8",
  staleDays: "7",
  highOccupancyPct: "80",
  lowOccupancyPct: "40",
  targetMarginPct: "10",
  scarcityMarginPct: "10",
  ruleCheaper: "on",
  ruleStale: "on",
};
const known = { categoryIds: new Set(["suv", "eco"]), offsets: [0, 30, 60] };
const parse = (over: Record<string, string> = {}, extra: [string, string][] = []) => {
  const v = { ...base, ...over };
  return parseAlertSettingsForm((k) => v[k] ?? null, [...Object.entries(v), ...extra], known);
};

describe("parseAlertSettingsForm", () => {
  it("lee números, base y reglas prendidas (checkbox ausente = apagada)", () => {
    const r = parse();
    if ("error" in r) throw new Error(r.error);
    expect(r.settings).toMatchObject({ diffThresholdPct: 15, baseMode: "average", ruleCheaper: true, rulePricier: false, ruleStale: true });
    expect(r.staleDays).toBe(7);
  });
  it("umbral propio de SUV +30; vacío o igual al general no se guarda; categorías o vistas desconocidas se ignoran", () => {
    const r = parse({}, [
      ["override.suv.30", "10"],
      ["override.eco.0", ""],
      ["override.eco.60", "15"],
      ["override.otra.30", "5"],
      ["override.suv.45", "5"],
    ]);
    if ("error" in r) throw new Error(r.error);
    expect(r.overrides).toEqual([{ categoryId: "suv", offsetDays: 30, diffThresholdPct: 10 }]);
  });
  it("valida rangos y enteros", () => {
    expect(parse({ diffThresholdPct: "0" })).toEqual({ error: "Umbral de diferencia: tiene que estar entre 1 y 500." });
    expect(parse({ lowOccupancyPct: "80" })).toEqual({ error: "La ocupación baja tiene que ser menor que la alta." });
    expect(parse({ dailyHour: "24" })).toEqual({ error: "Hora de la revisión diaria: tiene que estar entre 0 y 23." });
    expect(parse({ weeklyChangePct: "x" })).toEqual({ error: "Umbral de variación semanal: poné un número entero." });
    expect(parse({}, [["override.suv.30", "abc"]])).toEqual({ error: "Umbral por categoría: poné un número entero." });
  });
});
