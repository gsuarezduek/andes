import { describe, it, expect } from "vitest";
import { BASE_QUICK_REPLIES, fillQuickReply, hasBlank } from "@/lib/whatsapp/quick-reply-base";
import { normalizeShortcut } from "@/lib/whatsapp/quick-reply-match";

const conditions = { kmPerDay: 200, extraKmRate: 150, deductible: 600000, deductibleReduced: 300000 };
const normal = (s: string) => s.replace(/\s/g, " ");

describe("fillQuickReply", () => {
  it("completa los importes vigentes", () => {
    expect(normal(fillQuickReply("{km_dia} km, extra {km_extra}, franquicia {franquicia}", conditions))).toBe(
      "200 km, extra $ 150, franquicia $ 600.000",
    );
  });

  it("separa la franquicia de camionetas solo si es distinta", () => {
    const truck = { deductible: 900000, deductibleReduced: 300000, models: ["VW Amarok"] };
    const text = normal(fillQuickReply("{franquicia} / {franquicia_reducida}", { ...conditions, truck }));
    expect(text).toBe("$ 600.000 en autos y $ 900.000 en camionetas / $ 300.000");
  });

  it("un dato sin cargar queda como hueco, y con huecos no se puede enviar", () => {
    const text = fillQuickReply("Franquicia de {franquicia}", null);
    expect(text).toBe("Franquicia de [completar: franquicia]");
    expect(hasBlank(text)).toBe(true);
    expect(hasBlank("Listo, [gracias]")).toBe(false);
  });
});

it("los atajos de las plantillas base ya están normalizados y no se repiten", () => {
  const shortcuts = BASE_QUICK_REPLIES.map((r) => r.shortcut);
  expect(shortcuts.map(normalizeShortcut)).toEqual(shortcuts);
  expect(new Set(shortcuts).size).toBe(shortcuts.length);
});
