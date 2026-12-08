import { describe, expect, it } from "vitest";
import { agentDeleteBlocker, type AgentDeleteCandidate } from "@/lib/api/agent-delete";

const now = new Date("2026-12-08T20:00:00Z");
const base: AgentDeleteCandidate = {
  apiTokenId: "tok1",
  deletedAt: null,
  loadedAt: new Date("2026-12-08T10:00:00Z"),
  humanEdits: 0,
};

describe("agentDeleteBlocker", () => {
  it("deja borrar lo que cargó el mismo token hace poco", () => {
    expect(agentDeleteBlocker(base, "tok1", now)).toBeNull();
  });

  it("no deja borrar lo de otro token ni lo cargado por una persona", () => {
    expect(agentDeleteBlocker(base, "tok2", now)).toMatch(/hayas cargado vos/);
    expect(agentDeleteBlocker({ ...base, apiTokenId: null }, "tok1", now)).toMatch(/hayas cargado vos/);
  });

  it("avisa si ya estaba eliminado", () => {
    expect(agentDeleteBlocker({ ...base, deletedAt: now }, "tok1", now)).toMatch(/ya estaba eliminado/);
  });

  it("vence a las 24 h desde la carga", () => {
    expect(agentDeleteBlocker({ ...base, loadedAt: new Date("2026-12-07T20:00:00Z") }, "tok1", now)).toBeNull();
    expect(agentDeleteBlocker({ ...base, loadedAt: new Date("2026-12-07T19:59:00Z") }, "tok1", now)).toMatch(/24 h/);
  });

  it("no deja borrar lo que ya editó alguien del equipo", () => {
    expect(agentDeleteBlocker({ ...base, humanEdits: 1 }, "tok1", now)).toMatch(/editó/);
  });
});
