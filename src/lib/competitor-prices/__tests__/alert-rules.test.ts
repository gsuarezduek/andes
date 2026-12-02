import { describe, it, expect } from "vitest";
import {
  DEFAULT_ALERT_SETTINGS,
  evaluateRow,
  isDailyRunDue,
  reconcileAlerts,
  stableJson,
  type AlertCell,
  type AlertRowInput,
  type AlertSettings,
  type ExistingAlert,
} from "../alert-rules";

const settings: AlertSettings = { ...DEFAULT_ALERT_SETTINGS, staleDays: 7 };
const active = ["hertz", "europcar", "sixt", "avis", "budget"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));

function cell(competitorId: string, price: number | null, over: Partial<AlertCell> = {}): AlertCell {
  const name = active.find((a) => a.id === competitorId)?.name ?? competitorId;
  return {
    competitorId,
    competitorName: name,
    price,
    currency: price == null ? null : "ars",
    availability: price == null ? "unavailable" : "available",
    stale: false,
    ...over,
  };
}

function row(over: Partial<AlertRowInput>): AlertRowInput {
  return {
    categoryId: "eco",
    categoryLabel: "Económicos",
    offsetDays: 30,
    targetKey: "2027-01-01",
    ourPrice: 100,
    cells: [],
    activeCompetitors: active,
    previous: null,
    ...over,
  };
}

/** Solo las reglas de diferencia/disponibilidad/variación (la de precios viejos aparte). */
const noStale = { ...settings, ruleStale: false };
const rules = (r: AlertRowInput, s = noStale) => evaluateRow(r, s).map((a) => a.rule);

describe("diferencia contra la competencia", () => {
  it("Nosotros 100 vs 130 y 140 (promedio 135, −26%) → más baratos", () => {
    const out = evaluateRow(row({ cells: [cell("hertz", 130), cell("avis", 140)] }), noStale);
    expect(out.map((a) => a.rule)).toEqual(["cheaper"]);
    expect(out[0].payload).toMatchObject({ base: 135, deltaPct: -25.9, thresholdPct: 15 });
    expect(out[0].fingerprint).toBe("cheaper|eco|30");
    expect(out[0].title).toBe("Más baratos que la competencia · Económicos +30");
  });
  it("un solo competidor no alcanza (mínimo 2)", () => {
    expect(rules(row({ cells: [cell("hertz", 140)] }))).toEqual([]);
  });
  it("más caros en el umbral o más", () => {
    expect(rules(row({ ourPrice: 116, cells: [cell("hertz", 100), cell("avis", 100)] }))).toEqual(["pricier"]);
    expect(rules(row({ ourPrice: 114, cells: [cell("hertz", 100), cell("avis", 100)] }))).toEqual([]);
  });
  it("contra el mínimo, si se configura", () => {
    const r = row({ ourPrice: 100, cells: [cell("hertz", 125), cell("avis", 300)] });
    expect(rules(r, { ...noStale, baseMode: "minimum" })).toEqual(["cheaper"]);
    expect(evaluateRow(r, { ...noStale, baseMode: "minimum" })[0].payload).toMatchObject({ base: 125, deltaPct: -20 });
  });
  it("el umbral propio de la categoría × vista reemplaza al general", () => {
    const r = row({ ourPrice: 100, cells: [cell("hertz", 112), cell("avis", 112)] }); // −10,7%
    expect(rules(r)).toEqual([]);
    expect(rules({ ...r, diffThresholdPct: 10 })).toEqual(["cheaper"]);
  });
  it("monedas mezcladas: no compara", () => {
    expect(rules(row({ cells: [cell("hertz", 130), cell("avis", 140, { currency: "usd" })] }))).toEqual([]);
  });
  it("sin disponibilidad no entra en la base; limitada sí", () => {
    const r = row({ cells: [cell("hertz", 130), cell("sixt", null), cell("avis", 140, { availability: "limited" })] });
    const out = evaluateRow(r, { ...noStale, ruleLowAvailability: false });
    expect(out.map((a) => a.rule)).toEqual(["cheaper"]);
    expect(out[0].payload).toMatchObject({ base: 135 });
    expect(out[0].message).toContain("Con disponibilidad limitada: Avis");
  });
  it("sin tarifa propia no hay diferencia", () => {
    expect(rules(row({ ourPrice: null, cells: [cell("hertz", 130), cell("avis", 140)] }))).toEqual([]);
  });
  it("con las reglas apagadas no avisa", () => {
    const r = row({ cells: [cell("hertz", 130), cell("avis", 140)] });
    expect(rules(r, { ...noStale, ruleCheaper: false })).toEqual([]);
  });
});

describe("poca disponibilidad", () => {
  it("3 de 4 relevados sin stock (75% ≥ 50%) → avisa; Budget no relevado no cuenta", () => {
    const r = row({
      ourPrice: null,
      cells: [cell("europcar", null), cell("sixt", null), cell("avis", null), cell("hertz", 200)],
    });
    const out = evaluateRow(r, noStale);
    expect(out.map((a) => a.rule)).toEqual(["low_availability"]);
    expect(out[0].payload).toMatchObject({ surveyed: 4, pct: 75 });
    expect(out[0].message).toMatch(/^3 de 4 competidores relevados sin autos \(75%\)/);
  });
  it("por debajo del % pero con menos de N cotizando y algún sin stock → avisa", () => {
    const r = row({ ourPrice: null, cells: [cell("europcar", null), cell("hertz", 200), cell("avis", 210), cell("sixt", 220)] });
    expect(rules(r)).toEqual([]); // 25%, 3 con precio
    expect(rules(r, { ...noStale, minCompetitorsQuoting: 4 })).toEqual(["low_availability"]);
  });
  it("sin ningún sin stock no avisa aunque coticen pocos", () => {
    expect(rules(row({ ourPrice: null, cells: [cell("hertz", 200)] }))).toEqual([]);
  });
});

describe("precios viejos o sin cotizar", () => {
  it("una alerta por categoría × vista con los viejos y los que faltan", () => {
    const r = row({ ourPrice: null, cells: [cell("hertz", 200, { stale: true }), cell("avis", 200), cell("sixt", null)] });
    const out = evaluateRow(r, { ...settings, ruleLowAvailability: false });
    expect(out.map((a) => a.rule)).toEqual(["stale"]);
    expect(out[0].payload).toEqual({ targetKey: "2027-01-01", stale: ["Hertz"], missing: ["Europcar", "Budget"] });
  });
  it("todo cotizado y vigente → nada", () => {
    const r = row({ ourPrice: null, cells: active.map((a) => cell(a.id, 200)) });
    expect(evaluateRow(r, settings)).toEqual([]);
  });
});

describe("variación semanal", () => {
  const prev = [cell("hertz", 100), cell("avis", 100)];
  it("un competidor que sube 30% → alerta con su nombre (huella por competidor)", () => {
    const out = evaluateRow(row({ ourPrice: null, cells: [cell("hertz", 130), cell("avis", 100)], previous: prev }), noStale);
    expect(out.map((a) => a.fingerprint)).toEqual(["weekly_change|eco|30|hertz"]);
    expect(out[0].competitorName).toBe("Hertz");
  });
  it("el promedio también, si cambia el umbral o más", () => {
    const out = evaluateRow(row({ ourPrice: null, cells: [cell("hertz", 130), cell("avis", 130)], previous: prev }), noStale);
    expect(out.map((a) => a.fingerprint)).toEqual([
      "weekly_change|eco|30|hertz",
      "weekly_change|eco|30|avis",
      "weekly_change|eco|30|base",
    ]);
  });
  it("sin dato de la semana pasada o con menos del mínimo con precio no avisa", () => {
    expect(rules(row({ ourPrice: null, cells: [cell("hertz", 200), cell("avis", 200)], previous: [] }))).toEqual([]);
    expect(rules(row({ ourPrice: null, cells: [cell("hertz", 200)], previous: [cell("hertz", 100)] }))).toEqual([]);
  });
});

describe("reconcileAlerts (deduplicación)", () => {
  const desired = evaluateRow(row({ cells: [cell("hertz", 130), cell("avis", 140)] }), noStale);
  const existing = (over: Partial<ExistingAlert>): ExistingAlert => ({
    id: "a1",
    fingerprint: desired[0].fingerprint,
    status: "new",
    snoozed: false,
    title: desired[0].title,
    message: desired[0].message,
    payload: JSON.parse(JSON.stringify(desired[0].payload)),
    suggestedAction: desired[0].suggestedAction,
    ...over,
  });

  it("primera vez: crea una", () => {
    expect(reconcileAlerts(desired, [])).toMatchObject({ create: [{ rule: "cheaper" }], update: [], resolve: [] });
  });
  it("misma condición: no duplica ni actualiza (aunque jsonb reordene las claves)", () => {
    const reordered = Object.fromEntries(Object.entries(desired[0].payload).reverse());
    expect(reconcileAlerts(desired, [existing({ payload: reordered })])).toEqual({ create: [], update: [], resolve: [], unsnooze: [] });
  });
  it("cambió el número: actualiza la abierta (vista o nueva)", () => {
    const changes = reconcileAlerts(desired, [existing({ status: "seen", message: "otro" })]);
    expect(changes.create).toEqual([]);
    expect(changes.update.map((u) => u.id)).toEqual(["a1"]);
  });
  it("la condición dejó de cumplirse: se resuelve sola", () => {
    expect(reconcileAlerts([], [existing({})]).resolve).toEqual(["a1"]);
  });
  it("vuelve a cumplirse después de resuelta: alerta nueva", () => {
    expect(reconcileAlerts(desired, [existing({ status: "resolved" })]).create).toHaveLength(1);
  });
  it("resuelta a mano con la condición vigente: no se reabre; cuando se corta, se libera", () => {
    const snoozed = existing({ status: "resolved", snoozed: true });
    expect(reconcileAlerts(desired, [snoozed])).toEqual({ create: [], update: [], resolve: [], unsnooze: [] });
    expect(reconcileAlerts([], [snoozed]).unsnooze).toEqual(["a1"]);
  });
  it("huellas repetidas en una misma evaluación cuentan una vez", () => {
    expect(reconcileAlerts([...desired, ...desired], []).create).toHaveLength(1);
  });
});

describe("stableJson / isDailyRunDue", () => {
  it("ignora el orden de las claves", () => {
    expect(stableJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(stableJson({ a: [{ c: 3, d: 2 }], b: 1 }));
  });
  it("una vez por día a partir de la hora", () => {
    expect(isDailyRunDue({ todayKey: "2026-12-03", hour: 7, dailyHour: 8, lastRunKey: "2026-12-02" })).toBe(false);
    expect(isDailyRunDue({ todayKey: "2026-12-03", hour: 8, dailyHour: 8, lastRunKey: "2026-12-02" })).toBe(true);
    expect(isDailyRunDue({ todayKey: "2026-12-03", hour: 15, dailyHour: 8, lastRunKey: "2026-12-03" })).toBe(false);
    expect(isDailyRunDue({ todayKey: "2026-12-03", hour: 9, dailyHour: 8, lastRunKey: null })).toBe(true);
  });
});

// v137: ocupación propia y acción sugerida.
describe("cruce con la ocupación propia", () => {
  const occ = (pct: number, free: number, total = 10) => ({ pct, free, total, fromKey: "2027-01-01", toKey: "2027-01-04" });
  // Nosotros 100 vs promedio 122 → −18%.
  const base = row({ ourPrice: 100000, cells: [cell("hertz", 120000), cell("avis", 124000)] });

  it("−18% con ocupación 90% y con 30%: misma alerta, texto y sugerencia distintos", () => {
    const high = evaluateRow({ ...base, occupancy: occ(90, 1) }, noStale)[0];
    const low = evaluateRow({ ...base, occupancy: occ(30, 7) }, noStale)[0];
    expect(high.rule).toBe("cheaper");
    expect(low.rule).toBe("cheaper");
    expect(high.fingerprint).toBe(low.fingerprint);
    expect(high.message).toContain("Ocupación propia 90% (1 de 10 autos libres del 01/01 al 04/01).");
    expect(high.message).toContain("oportunidad de subir");
    expect(low.message).toContain("Ocupación propia 30%");
    expect(low.message).not.toContain("oportunidad de subir");
    expect(high.suggestedAction).toContain("Con la ocupación alta, hay margen.");
    expect(high.payload).toMatchObject({ occupancy: { pct: 90, free: 1, total: 10 } });
  });
  it("sin dato de reservas la alerta igual existe, sin inventar ocupación", () => {
    const out = evaluateRow(base, noStale)[0];
    expect(out.rule).toBe("cheaper");
    expect(out.message).not.toContain("Ocupación");
    expect(out.payload).not.toHaveProperty("occupancy");
  });
  it("caros con ocupación baja: riesgo de quedar parados", () => {
    const r = row({ ourPrice: 130000, cells: [cell("hertz", 100000), cell("avis", 100000)], occupancy: occ(20, 8) });
    const out = evaluateRow(r, noStale)[0];
    expect(out.rule).toBe("pricier");
    expect(out.message).toContain("riesgo de quedar sin alquilar; considerar bajar");
  });
  it("poca disponibilidad + ocupación alta: oportunidad de subir (sin base no inventa un precio)", () => {
    const r = row({
      ourPrice: 100000,
      occupancy: occ(85, 1),
      cells: [cell("europcar", null), cell("sixt", null), cell("hertz", 200000)],
    });
    const out = evaluateRow(r, noStale).find((a) => a.rule === "low_availability")!;
    expect(out.message).toContain("oportunidad de subir el precio");
    expect(out.suggestedPrice).toBeNull();
    expect(out.suggestedAction).toMatch(/^Oportunidad de subir Económicos \+30/);
  });
});

describe("acción sugerida", () => {
  it("promedio 150.000, margen 10%, nosotros 100.000 → sugiere ~135.000 (texto y precio)", () => {
    const r = row({ categoryLabel: "SUV", ourPrice: 100000, cells: [cell("hertz", 140000), cell("avis", 160000)] });
    const out = evaluateRow(r, noStale)[0];
    expect(out.suggestedPrice).toBe(135000);
    expect(out.suggestedAction?.replace(/\u00a0/g, " ")).toBe(
      "Subir SUV +30 a ~$ 135.000/día para quedar 10% debajo del promedio de la competencia ($ 150.000).",
    );
    expect(out.payload).toMatchObject({ suggestedPrice: 135000 });
  });
  it("más caros: sugiere bajar al mismo objetivo", () => {
    const r = row({ ourPrice: 130000, cells: [cell("hertz", 100000), cell("avis", 100000)] });
    expect(evaluateRow(r, noStale)[0]).toMatchObject({ rule: "pricier", suggestedPrice: 90000 });
  });
  it("si el margen deja el objetivo por debajo de lo que ya cobramos, no sugiere bajar subiendo", () => {
    const r = row({ ourPrice: 84000, cells: [cell("hertz", 100000), cell("avis", 100000)] });
    const out = evaluateRow(r, { ...noStale, targetMarginPct: 20 })[0];
    expect(out.rule).toBe("cheaper");
    expect(out.suggestedPrice).toBeNull();
  });
  it("precios viejos: 'Cotizar…' sin precio", () => {
    const r = row({ ourPrice: null, cells: [cell("hertz", 100, { stale: true })] });
    const out = evaluateRow(r, { ...settings, ruleLowAvailability: false })[0];
    expect(out.suggestedAction).toBe("Cotizar Económicos +30: Hertz (precio viejo), Europcar (sin cotizar), Sixt (sin cotizar), Avis (sin cotizar), Budget (sin cotizar).");
    expect(out.suggestedPrice).toBeNull();
  });
  it("variación semanal: avisa si el salto nos dejó fuera del umbral", () => {
    const r = row({
      ourPrice: 100000,
      cells: [cell("hertz", 130000), cell("avis", 100000)],
      previous: [cell("hertz", 100000), cell("avis", 100000)],
    });
    const out = evaluateRow(r, { ...noStale, ruleCheaper: false }).find((a) => a.rule === "weekly_change")!;
    expect(out.suggestedAction).toBe("Informativo: seguimos −13% vs. el promedio de la competencia, dentro del umbral de 15%.");
  });
  it("una sugerencia que cambia actualiza la alerta abierta", () => {
    const d1 = evaluateRow(row({ ourPrice: 100000, cells: [cell("hertz", 140000), cell("avis", 160000)] }), noStale);
    const changes = reconcileAlerts(d1, [
      {
        id: "a1",
        fingerprint: d1[0].fingerprint,
        status: "seen",
        snoozed: false,
        title: d1[0].title,
        message: d1[0].message,
        payload: d1[0].payload,
        suggestedAction: "otra",
      },
    ]);
    expect(changes.update).toMatchObject([{ id: "a1", suggestedPrice: 135000 }]);
  });
});
