import { describe, it, expect } from "vitest";
import { BASE_QUICK_REPLIES, hasBlank } from "@/lib/whatsapp/quick-reply-base";
import { normalizeShortcut } from "@/lib/whatsapp/quick-reply-match";
import { findMarkers } from "@/lib/whatsapp/template-vars";

describe("hasBlank", () => {
  it("detecta los huecos [completar: …] y nada más", () => {
    expect(hasBlank("Franquicia de [completar: franquicia]")).toBe(true);
    expect(hasBlank("Listo, [gracias]")).toBe(false);
  });
});

it("los atajos de las plantillas base ya están normalizados y no se repiten", () => {
  const shortcuts = BASE_QUICK_REPLIES.map((r) => r.shortcut);
  expect(shortcuts.map(normalizeShortcut)).toEqual(shortcuts);
  expect(new Set(shortcuts).size).toBe(shortcuts.length);
});

it("las plantillas base usan las variables nuevas", () => {
  const keys = BASE_QUICK_REPLIES.flatMap((r) => findMarkers(r.text).map((m) => m.key));
  expect(keys).toEqual(["franquicia", "franquicia_reducida", "km_incluidos", "km_extra"]);
});
