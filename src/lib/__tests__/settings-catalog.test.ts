import { describe, it, expect } from "vitest";
import { SETTINGS_ITEMS } from "@/lib/settings-catalog";
import { getCommands } from "@/lib/command-palette";

describe("SETTINGS_SECTIONS (v234)", () => {
  it("cada pantalla de Configuración está en la paleta, con el mismo nombre y solo para admin", () => {
    const admin = getCommands(true);
    for (const item of SETTINGS_ITEMS) {
      expect(admin.find((c) => c.href === item.href)).toMatchObject({ label: item.title, group: "Configuración", adminOnly: true });
    }
    const employee = getCommands(false);
    expect(employee.some((c) => SETTINGS_ITEMS.some((i) => i.href === c.href))).toBe(false);
  });

  it("ids y rutas no se repiten en la paleta", () => {
    const commands = getCommands(true);
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
    expect(new Set(commands.map((c) => c.href)).size).toBe(commands.length);
  });
});
