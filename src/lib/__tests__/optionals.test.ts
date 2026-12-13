import { describe, expect, it } from "vitest";
import { parseOptionals, isInsuranceUpgrade, resolveOptionals } from "@/lib/sync/optionals";
import type { RawOptional } from "@/lib/sync/types";

const CATALOG: RawOptional[] = [
  { id: 3, name: "200km extra camionetas", cost: 23000, perDay: false, hasMany: true },
  { id: 4, name: "200km extras autos", cost: 20000, perDay: false, hasMany: false },
  { id: 5, name: "Mejora de Seguro", cost: 20000, perDay: true, hasMany: false },
];

describe("parseOptionals", () => {
  it("parsea id:cantidad;", () => {
    expect(parseOptionals("4:1;5:1;")).toEqual([
      { id: 4, qty: 1 },
      { id: 5, qty: 1 },
    ]);
  });
  it("cantidad ausente = 1 y descarta basura", () => {
    expect(parseOptionals("4;")).toEqual([{ id: 4, qty: 1 }]);
    expect(parseOptionals("")).toEqual([]);
    expect(parseOptionals(null)).toEqual([]);
    expect(parseOptionals("x:1;")).toEqual([]);
  });
});

describe("isInsuranceUpgrade", () => {
  it("detecta por nombre", () => {
    expect(isInsuranceUpgrade("Mejora de Seguro")).toBe(true);
    expect(isInsuranceUpgrade("200km extras autos")).toBe(false);
  });
});

const NONE = { accessoriesDesc: null, accessoriesAmount: null, kmPacks: null, kmPackPrice: null };

describe("resolveOptionals", () => {
  it("mejora de seguro es flag, no accesorio", () => {
    expect(resolveOptionals("5:1;", CATALOG, 3)).toEqual({ ...NONE, insuranceUpgrade: true });
  });

  it("pack de km → cantidad y precio por pack, no accesorio (v209)", () => {
    expect(resolveOptionals("4:1;", CATALOG, 5)).toEqual({ ...NONE, insuranceUpgrade: false, kmPacks: 1, kmPackPrice: 20000 });
  });

  it("mezcla: seguro (flag) + km (packs) + otro opcional (accesorio)", () => {
    const catalog = [...CATALOG, { id: 6, name: "Silla de bebé", cost: 5000, perDay: true, hasMany: true }];
    expect(resolveOptionals("4:1;5:1;6:1;", catalog, 4)).toEqual({
      insuranceUpgrade: true,
      accessoriesDesc: "Silla de bebé",
      accessoriesAmount: 20000,
      kmPacks: 1,
      kmPackPrice: 20000,
    });
  });

  it("cantidad > 1 suma packs", () => {
    expect(resolveOptionals("3:2;", CATALOG, 3)).toEqual({ ...NONE, insuranceUpgrade: false, kmPacks: 2, kmPackPrice: 23000 });
  });

  it("ids desconocidos se ignoran", () => {
    expect(resolveOptionals("99:1;4:1;", CATALOG, 10)).toEqual({ ...NONE, insuranceUpgrade: false, kmPacks: 1, kmPackPrice: 20000 });
  });

  it("sin opcionales → todo vacío", () => {
    expect(resolveOptionals(null, CATALOG, 3)).toEqual({ ...NONE, insuranceUpgrade: false });
  });
});
