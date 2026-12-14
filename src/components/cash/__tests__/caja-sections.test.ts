import { describe, it, expect } from "vitest";
import { cajaHref, resolveCajaSection } from "../caja-sections";

describe("resolveCajaSection", () => {
  it("sin pestaña o desconocida abre Movimientos", () => {
    expect(resolveCajaSection(null)).toEqual({ tab: "movimientos" });
    expect(resolveCajaSection("cualquiera")).toEqual({ tab: "movimientos" });
  });
  it("cada pestaña abre con su sub-pestaña por defecto", () => {
    expect(resolveCajaSection("pendientes")).toEqual({ tab: "pendientes", sub: "resolver" });
    expect(resolveCajaSection("proveedores")).toEqual({ tab: "proveedores", sub: "proveedores" });
    expect(resolveCajaSection("saldos")).toEqual({ tab: "saldos", sub: "cuentas" });
  });
  it("respeta un sub válido y descarta uno de otra pestaña", () => {
    expect(resolveCajaSection("pendientes", "facturacion")).toEqual({ tab: "pendientes", sub: "facturacion" });
    expect(resolveCajaSection("proveedores", "asociados")).toEqual({ tab: "proveedores", sub: "asociados" });
    expect(resolveCajaSection("pendientes", "asociados")).toEqual({ tab: "pendientes", sub: "resolver" });
  });
  it("traduce los links viejos a la pestaña que los contiene", () => {
    expect(resolveCajaSection("garantias")).toEqual({ tab: "pendientes", sub: "garantias" });
    expect(resolveCajaSection("facturacion")).toEqual({ tab: "pendientes", sub: "facturacion" });
    expect(resolveCajaSection("asociados")).toEqual({ tab: "proveedores", sub: "asociados" });
    expect(resolveCajaSection("cheques")).toEqual({ tab: "saldos", sub: "cheques" });
  });
});

describe("cajaHref", () => {
  it("arma la URL sin repetir la sub-pestaña por defecto", () => {
    expect(cajaHref("movimientos")).toBe("/caja");
    expect(cajaHref("pendientes", "resolver")).toBe("/caja?tab=pendientes");
    expect(cajaHref("pendientes", "garantias")).toBe("/caja?tab=pendientes&sub=garantias");
    expect(cajaHref("saldos", "cheques")).toBe("/caja/cheques");
  });
});
