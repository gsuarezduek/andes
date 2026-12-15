import { describe, expect, it } from "vitest";
import { botGate, type BotGate } from "@/lib/whatsapp/bot/gate";

const base: BotGate = {
  globalEnabled: true,
  botEnabled: true,
  delegated: false,
  internal: false,
  trainingPhone: false,
  withinSchedule: true,
  onlyNewConversations: true,
};

describe("botGate", () => {
  it("automático: prendido y en horario; con onlyNewConversations hay que mirar si escribió una persona", () => {
    expect(botGate(base)).toBe("check_human");
    expect(botGate({ ...base, onlyNewConversations: false })).toBe("reply");
    expect(botGate({ ...base, withinSchedule: false })).toBe("skip");
    expect(botGate({ ...base, globalEnabled: false })).toBe("skip");
  });

  it("delegado (Bot a cargo): contesta con la cuenta apagada, fuera de horario y aunque haya escrito una persona", () => {
    const delegated = { ...base, delegated: true };
    expect(botGate(delegated)).toBe("reply");
    expect(botGate({ ...delegated, globalEnabled: false, withinSchedule: false })).toBe("reply");
  });

  it("tomado por el equipo (botEnabled en false): nunca contesta, ni delegado ni de entrenamiento", () => {
    expect(botGate({ ...base, botEnabled: false })).toBe("skip");
    expect(botGate({ ...base, botEnabled: false, delegated: true })).toBe("skip");
    expect(botGate({ ...base, botEnabled: false, trainingPhone: true })).toBe("skip");
  });

  it("teléfono de entrenamiento: ignora horario y onlyNewConversations, pero no el apagado de la cuenta", () => {
    const training = { ...base, trainingPhone: true, withinSchedule: false };
    expect(botGate(training)).toBe("reply");
    expect(botGate({ ...training, globalEnabled: false })).toBe("skip");
  });

  it("chat interno (Equipo o Proveedor a mano): nunca contesta, ni de entrenamiento; solo si se lo delega", () => {
    const internal = { ...base, internal: true, onlyNewConversations: false };
    expect(botGate(internal)).toBe("skip");
    expect(botGate({ ...internal, trainingPhone: true })).toBe("skip");
    expect(botGate({ ...internal, delegated: true })).toBe("reply");
  });
});
