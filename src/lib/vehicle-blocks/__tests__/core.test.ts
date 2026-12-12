import { describe, it, expect } from "vitest";
import { formatBlockRange, parseAndesBlockRef, planWebBlockAction, overlappingBlockWhere } from "../core";

const now = new Date("2026-12-12T15:00:00Z");
const future = new Date("2026-12-20T03:00:00Z");
const past = new Date("2026-12-10T03:00:00Z");
const own = { ownership: "own" as const, wpCarId: 5 };

describe("parseAndesBlockRef", () => {
  it("saca el id de la marca que deja andes-sync, aunque haya más texto", () => {
    expect(parseAndesBlockRef("Bloqueo cargado desde Andes: se cambia o se libera desde Andes, no acá.\nandes-block:cmx1abc23def")).toBe(
      "cmx1abc23def",
    );
  });

  it("sin marca, o vacío, no es un bloqueo", () => {
    expect(parseAndesBlockRef("Cliente llega tarde")).toBeNull();
    expect(parseAndesBlockRef("")).toBeNull();
    expect(parseAndesBlockRef(null)).toBeNull();
    expect(parseAndesBlockRef("andes-block:abc")).toBeNull(); // muy corto
  });
});

describe("planWebBlockAction", () => {
  it("un bloqueo nuevo de un auto propio de la web se crea", () => {
    expect(planWebBlockAction({ wpOrderId: null, releasedAt: null, endAt: future }, own, now)).toBe("create");
  });

  it("uno que ya está en la web se actualiza", () => {
    expect(planWebBlockAction({ wpOrderId: 3501, releasedAt: null, endAt: future }, own, now)).toBe("update");
  });

  it("liberado: se cancela en la web solo si llegó a estar", () => {
    expect(planWebBlockAction({ wpOrderId: 3501, releasedAt: now, endAt: future }, own, now)).toBe("release");
    expect(planWebBlockAction({ wpOrderId: null, releasedAt: now, endAt: future }, own, now)).toBe("none");
  });

  it("un auto de tercero o sin modelo de la web queda solo en Andes", () => {
    expect(planWebBlockAction({ wpOrderId: null, releasedAt: null, endAt: future }, { ownership: "third_party", wpCarId: 5 }, now)).toBe(
      "skip",
    );
    expect(planWebBlockAction({ wpOrderId: null, releasedAt: null, endAt: future }, { ownership: "own", wpCarId: null }, now)).toBe(
      "skip",
    );
  });

  it("un bloqueo que ya terminó y nunca llegó a la web no se publica", () => {
    expect(planWebBlockAction({ wpOrderId: null, releasedAt: null, endAt: past }, own, now)).toBe("skip");
  });
});

describe("overlappingBlockWhere", () => {
  it("solo los no liberados que se cruzan con el rango (fin exclusivo)", () => {
    const a = new Date("2026-12-14T03:00:00Z");
    const b = new Date("2026-12-16T03:00:00Z");
    expect(overlappingBlockWhere(a, b)).toEqual({ releasedAt: null, startAt: { lt: b }, endAt: { gt: a } });
  });
});

describe("formatBlockRange", () => {
  it("días completos: del primer al último día (el fin guardado es exclusivo)", () => {
    // 21/12 00:00 → 24/12 00:00 de Mendoza (UTC−3)
    expect(formatBlockRange(new Date("2026-12-21T03:00:00Z"), new Date("2026-12-24T03:00:00Z"))).toBe("del 21/12/2026 al 23/12/2026");
  });

  it("un solo día completo", () => {
    expect(formatBlockRange(new Date("2026-12-21T03:00:00Z"), new Date("2026-12-22T03:00:00Z"))).toBe("el 21/12/2026");
  });

  it("con horario, la hora junto a su día", () => {
    expect(formatBlockRange(new Date("2026-12-21T12:00:00Z"), new Date("2026-12-23T23:00:00Z"))).toBe(
      "del 21/12/2026 09:00 al 23/12/2026 20:00",
    );
  });
});
