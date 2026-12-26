import { describe, expect, it } from "vitest";
import { stepIssue, validateStep } from "../logic";
import type { Draft } from "../types";

const items = [
  { id: "a", label: "Luces" },
  { id: "b", label: "Rueda de auxilio" },
];

const draft = (extra: Partial<Draft> = {}): Draft =>
  ({
    vehicleId: "v1",
    clientName: "Ana",
    km: "1000",
    kmConfirmed: false,
    checklist: { a: "ok", b: "ok" },
    damages: [],
    photos: [{ id: "p1" }],
    returnedAt: "",
    ...extra,
  }) as unknown as Draft;

describe("stepIssue: qué campo señala «Siguiente» (v287)", () => {
  it("km vacío apunta al campo de km", () => {
    expect(stepIssue("Estado", draft({ km: "" }), true, items)).toEqual({
      message: "Ingresá el kilometraje.",
      field: "km",
    });
  });

  it("checklist incompleto apunta al primer ítem sin decidir", () => {
    const issue = stepIssue("Estado", draft({ checklist: { a: "ok" } }), true, items);
    expect(issue?.field).toBe("checklist:b");
    expect(issue?.message).toContain("faltan 1");
  });

  it("daño sin descripción apunta a ese daño", () => {
    const damages = [
      { id: "d1", posX: 0, posY: 0, description: "rayón" },
      { id: "d2", posX: 0, posY: 0, description: " " },
    ];
    expect(stepIssue("Daños", draft({ damages } as Partial<Draft>), true, items)?.field).toBe("damage:d2");
  });

  it("sin fotos apunta a los botones de foto; sin nombre de cliente no hay campo", () => {
    expect(stepIssue("Fotos", draft({ photos: [] }), true, items)?.field).toBe("photos");
    expect(stepIssue("Datos", draft({ clientName: "" }), true, items)).toEqual({ message: "Ingresá el nombre del cliente." });
  });

  it("validateStep sigue devolviendo solo el texto", () => {
    expect(validateStep("Estado", draft({ km: "" }), true, items)).toBe("Ingresá el kilometraje.");
    expect(validateStep("Estado", draft(), true, items)).toBeUndefined();
  });
});
