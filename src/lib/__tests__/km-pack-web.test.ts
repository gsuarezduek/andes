import { describe, it, expect } from "vitest";
import { kmPackKind, kmPackMismatches, webKmPacks } from "@/lib/km-pack-web";

// Los nombres reales del catálogo de MDZ (docs/wordpress-mapping.md).
const catalog = [
  { name: "200km camionetas", cost: 23000, perDay: false },
  { name: "200km autos", cost: 20000, perDay: false },
  { name: "Mejora de Seguro", cost: 20000, perDay: true },
];

describe("kmPackKind", () => {
  it("reconoce los packs de km por el nombre", () => {
    expect(kmPackKind("200km autos")).toBe("car");
    expect(kmPackKind("200km camionetas")).toBe("truck");
    expect(kmPackKind("Pack 200 KM Camioneta")).toBe("truck");
    expect(kmPackKind("Kilómetros adicionales")).toBe("car");
  });
  it("lo demás no es un pack", () => {
    expect(kmPackKind("Mejora de Seguro")).toBeNull();
    expect(kmPackKind("Silla de bebé")).toBeNull();
  });
});

describe("kmPackMismatches", () => {
  it("toma el pack de cada tipo", () => {
    expect(webKmPacks(catalog)).toEqual({
      car: { name: "200km autos", cost: 20000, perDay: false },
      truck: { name: "200km camionetas", cost: 23000, perDay: false },
    });
  });

  it("nada si coinciden", () => {
    expect(kmPackMismatches(catalog, { kmPackPrice: 20000, kmPackPriceTruck: 23000 })).toEqual([]);
  });

  it("avisa el tipo que no coincide", () => {
    const out = kmPackMismatches(catalog, { kmPackPrice: 25000, kmPackPriceTruck: 23000 });
    expect(out).toEqual([{ kind: "car", andes: 25000, web: catalog[1], perDay: false }]);
  });

  it("camionetas vacío en Andes = el de autos, como en la entrega", () => {
    const out = kmPackMismatches(catalog, { kmPackPrice: 20000, kmPackPriceTruck: null });
    expect(out.map((m) => [m.kind, m.andes])).toEqual([["truck", 20000]]);
  });

  it("avisa si en Andes no está cargado o la web lo cobra por día", () => {
    expect(kmPackMismatches(catalog, { kmPackPrice: null, kmPackPriceTruck: null }).map((m) => m.kind)).toEqual(["car", "truck"]);
    const perDay = [{ name: "200km autos", cost: 20000, perDay: true }];
    expect(kmPackMismatches(perDay, { kmPackPrice: 20000, kmPackPriceTruck: null })[0].perDay).toBe(true);
  });

  it("sin catálogo de la web no hay nada que comparar", () => {
    expect(kmPackMismatches([], { kmPackPrice: 25000, kmPackPriceTruck: 35000 })).toEqual([]);
  });
});
