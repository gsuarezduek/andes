import { describe, it, expect } from "vitest";
import {
  applyReplacements,
  detectFixedAmounts,
  fillTemplate,
  hasUnresolvedMarker,
  modelSlug,
  splitByMarkers,
  unresolvedMarkers,
  upgradeLegacyMarkers,
  type TemplateContext,
  type TemplateVariable,
} from "@/lib/whatsapp/template-vars";

const v = (key: string, value: string | null, amount: number | null, kind: TemplateVariable["kind"], hints: string[] = []): TemplateVariable => ({
  key,
  group: "g",
  label: key,
  value,
  amount,
  kind,
  hints,
  ...(value == null ? { missingReason: "sin tarifa" } : {}),
});

const ctx: TemplateContext = {
  priceDate: "2026-12-05",
  priceDateFromInquiry: false,
  variables: [
    v("precio:polo", "$ 85.000", 85000, "money", ["polo"]),
    v("precio:cronos_full", "$ 85.000", 85000, "money", ["cronos", "full"]),
    v("precio:tera", null, null, "money", ["tera"]),
    v("entrega_hotel", "$ 27.500 en autos y $ 33.000 en camionetas", null, "money", ["hotel"]),
    v("entrega_hotel:auto", "$ 27.500", 27500, "money", ["hotel", "auto"]),
    v("entrega_hotel:camioneta", "$ 33.000", 33000, "money", ["hotel", "camioneta"]),
    v("franquicia", "$ 600.000", 600000, "money", ["franquicia"]),
    v("franquicia:auto", "$ 600.000", 600000, "money", ["franquicia", "auto"]),
    v("km_incluidos", "200", 200, "number", ["km"]),
    v("km_extra", "$ 150", 150, "money", ["extra", "km"]),
    v("hora_extra", "10%", 10, "percent", ["hora"]),
  ],
};

describe("modelSlug", () => {
  it("se queda con el nombre del modelo, sin motor, año ni caja", () => {
    expect(modelSlug("Polo 1.0 Automático 2026")).toBe("polo");
    expect(modelSlug("Cronos Full")).toBe("cronos_full");
    expect(modelSlug("Kwid Iconic 1.0")).toBe("kwid_iconic");
    expect(modelSlug("Spin Premier Automática 2025")).toBe("spin_premier");
    expect(modelSlug("1.6")).toBe("");
  });
});

describe("fillTemplate", () => {
  it("reemplaza las variables con valor y deja las que no tienen", () => {
    expect(fillTemplate("Polo {{precio:polo}}, Tera {{ precio:tera }}", ctx)).toBe("Polo $ 85.000, Tera {{ precio:tera }}");
  });

  it("entiende los datos del formato viejo", () => {
    expect(fillTemplate("{km_dia} km, extra {km_extra}, franquicia {franquicia}", ctx)).toBe("200 km, extra $ 150, franquicia $ 600.000");
    expect(upgradeLegacyMarkers("{franquicia_reducida} y {{franquicia}}")).toBe("{{franquicia_reducida}} y {{franquicia}}");
  });

  it("no toca llaves que no son variables", () => {
    expect(fillTemplate("{hola} y { {{x", ctx)).toBe("{hola} y { {{x");
  });
});

describe("unresolvedMarkers", () => {
  it("explica por qué falta cada uno", () => {
    const text = fillTemplate("{{precio:tera}} {{precio:gol}} {{inventado}} {{precio:polo}}", ctx);
    expect(unresolvedMarkers(text, ctx).map((m) => [m.key, m.reason])).toEqual([
      ["precio:tera", "sin tarifa"],
      ["precio:gol", "no hay ningún modelo activo con ese nombre (¿se dio de baja?)"],
      ["inventado", "no existe ese dato"],
    ]);
    expect(hasUnresolvedMarker(text)).toBe(true);
    expect(hasUnresolvedMarker("Sale $ 85.000")).toBe(false);
  });

  it("parte el texto para pintar los marcadores", () => {
    expect(splitByMarkers("a {{x}} b")).toEqual([
      { text: "a ", marker: false },
      { text: "{{x}}", marker: true },
      { text: " b", marker: false },
    ]);
  });
});

describe("detectFixedAmounts", () => {
  it("propone la variable por el valor y por las palabras de alrededor", () => {
    const text = "El Polo sale $85.000 por día.\nEl Cronos Full, $ 85.000.\nHotel: $27.500. Hora extra 10 %.";
    const found = detectFixedAmounts(text, ctx).map((p) => [p.original, p.suggested]);
    expect(found).toEqual([
      ["$85.000", "precio:polo"],
      ["$ 85.000", "precio:cronos_full"],
      ["$27.500", "entrega_hotel:auto"],
      ["10 %", "hora_extra"],
    ]);
  });

  it("sin pistas y con empate, no elige; sin coincidencia, lo marca igual", () => {
    const [tie, none] = detectFixedAmounts("Sale $85.000. Antes $70.000", ctx);
    expect(tie.candidates).toEqual(["precio:polo", "precio:cronos_full"]);
    expect(tie.suggested).toBeNull();
    expect(none.candidates).toEqual([]);
    expect(none.suggested).toBeNull();
  });

  it("prefiere la variable general cuando auto y camioneta valen lo mismo", () => {
    expect(detectFixedAmounts("La franquicia es de $600.000", ctx)[0].suggested).toBe("franquicia");
  });

  it("los km solo cuentan si coinciden y hablan de por día; los datos viejos se pasan al formato nuevo", () => {
    const found = detectFixedAmounts("Incluye 200 km por día ({km_extra} el extra).\nPack de 200 km.", ctx);
    expect(found.map((p) => [p.original, p.suggested])).toEqual([
      ["200 km", "km_incluidos"],
      ["{km_extra}", "km_extra"],
    ]);
  });

  it("no toca lo que ya es una variable", () => {
    expect(detectFixedAmounts("Sale {{precio:polo}}", ctx)).toEqual([]);
  });
});

describe("applyReplacements", () => {
  it("reemplaza de atrás para adelante y corta si el texto cambió", () => {
    const text = "Polo $85.000, hotel $27.500";
    const props = detectFixedAmounts(text, ctx);
    const out = applyReplacements(
      text,
      props.map((p) => ({ start: p.start, original: p.original, key: p.suggested! })),
    );
    expect(out).toBe("Polo {{precio:polo}}, hotel {{entrega_hotel:auto}}");
    expect(applyReplacements("otro texto", [{ start: 5, original: "$85.000", key: "precio:polo" }])).toBeNull();
  });
});
