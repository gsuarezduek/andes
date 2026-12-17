import { describe, it, expect } from "vitest";
import { findMatches, foldForSearch, searchSnippet } from "@/lib/whatsapp/chat-search";

describe("buscador del chat (v244)", () => {
  it("pliega tildes y mayúsculas sin cambiar el largo", () => {
    expect(foldForSearch("¿Cuánto SALE?")).toBe("¿cuanto sale?");
    const withEmoji = "Ñandú 😀 ok";
    expect(foldForSearch(withEmoji)).toHaveLength(withEmoji.length);
  });

  it("encuentra todas las apariciones, con o sin tildes", () => {
    expect(findMatches("Cuánto sale? cuanto?", "cuanto")).toEqual([
      [0, 6],
      [13, 19],
    ]);
    expect(findMatches("el aeropuerto", "AEROPUERTO")).toEqual([[3, 13]]);
    expect(findMatches("hola", "  ")).toEqual([]);
  });

  it("marca la coincidencia sobre el texto original", () => {
    expect(searchSnippet("¿Cuánto sale\nel Cronos?", "cuanto")).toEqual([
      { text: "¿", match: false },
      { text: "Cuánto", match: true },
      { text: " sale el Cronos?", match: false },
    ]);
  });

  it("recorta un mensaje largo alrededor de la coincidencia", () => {
    const text = `${"a".repeat(100)} cronos ${"b".repeat(200)}`;
    const parts = searchSnippet(text, "cronos")!;
    expect(parts[0]).toEqual({ text: "…", match: false });
    expect(parts.at(-1)).toEqual({ text: "…", match: false });
    expect(parts.find((p) => p.match)?.text).toBe("cronos");
  });

  it("sin coincidencia devuelve null", () => {
    expect(searchSnippet("hola", "chau")).toBeNull();
  });
});
