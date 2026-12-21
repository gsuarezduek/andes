import { describe, expect, it } from "vitest";
import { fxRefreshDue, parseBluelyticsBlue, parseDolarApiBlue, resolveFx } from "../fx";

describe("lectores de las APIs del blue", () => {
  it("dolarapi: toma la venta del blue (respuesta real del 21/12/2026)", () => {
    expect(
      parseDolarApiBlue({ moneda: "USD", casa: "blue", nombre: "Blue", compra: 1685, venta: 1705, fechaActualizacion: "2026-12-21T20:05:00.000Z" }),
    ).toBe(1705);
    expect(parseDolarApiBlue({ casa: "oficial", venta: 1655 })).toBeNull();
    expect(parseDolarApiBlue({ casa: "blue", venta: "x" })).toBeNull();
    expect(parseDolarApiBlue(null)).toBeNull();
  });

  it("bluelytics: toma value_sell del blue (respuesta real del 21/12/2026)", () => {
    expect(
      parseBluelyticsBlue({
        oficial: { value_avg: 1630, value_sell: 1655, value_buy: 1605 },
        blue: { value_avg: 1695, value_sell: 1705, value_buy: 1685 },
      }),
    ).toBe(1705);
    expect(parseBluelyticsBlue({ oficial: { value_sell: 1655 } })).toBeNull();
  });
});

describe("resolveFx", () => {
  const lastAuto = { rate: 1705, source: "dolarapi", createdAt: new Date("2026-12-21T20:00:00Z") };
  const base = { manualRate: null, manualSetAt: null, manualSetByName: null, lastAuto, lastCheckedAt: null, lastError: null };

  it("automático: el último de la API", () => {
    expect(resolveFx({ ...base, mode: "auto" })).toMatchObject({ mode: "auto", rate: 1705, source: "dolarapi" });
  });

  it("a mano manda sobre la API", () => {
    const at = new Date("2026-12-22T10:00:00Z");
    expect(resolveFx({ ...base, mode: "manual", manualRate: 1650, manualSetAt: at, manualSetByName: "Gastón" })).toMatchObject({
      mode: "manual",
      rate: 1650,
      source: "manual",
      since: at,
      autoRate: 1705,
    });
  });

  it("manual sin valor cae en automático", () => {
    expect(resolveFx({ ...base, mode: "manual" })).toMatchObject({ mode: "auto", rate: 1705 });
  });

  it("sin nada todavía", () => {
    expect(resolveFx({ ...base, mode: "auto", lastAuto: null })).toMatchObject({ rate: null, source: null });
  });
});

describe("fxRefreshDue", () => {
  const now = new Date("2026-12-21T20:00:00Z");
  it("una vez por hora", () => {
    expect(fxRefreshDue(null, now)).toBe(true);
    expect(fxRefreshDue(new Date("2026-12-21T19:30:00Z"), now)).toBe(false);
    expect(fxRefreshDue(new Date("2026-12-21T19:00:00Z"), now)).toBe(true);
  });
});
