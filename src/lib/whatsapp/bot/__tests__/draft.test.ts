import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, generateBotReply } = vi.hoisted(() => ({
  prismaMock: { whatsAppBotConfig: { upsert: vi.fn() }, whatsAppConversation: { findUnique: vi.fn() } },
  generateBotReply: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/llm-key", () => ({ hasLlmKey: async () => true }));
vi.mock("@/lib/whatsapp/bot/reply", () => ({ generateBotReply }));
vi.mock("@/lib/whatsapp/bot/context", async (original) => ({
  ...(await original<object>()),
  buildReplyInput: async (_config: unknown, _conversation: unknown, transcript: unknown) => ({ contextLine: "ctx", transcript }),
}));

import { draftReply } from "@/lib/whatsapp/bot/draft";

const withMessages = (...messages: { direction: "in" | "out"; body: string | null }[]) =>
  prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ phoneE164: "+1", messages: [...messages].reverse() });

describe("draftReply", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.whatsAppBotConfig.upsert.mockResolvedValue({});
    generateBotReply.mockResolvedValue({ reply: " Hola ", escalate: false, escalateReason: null });
  });

  it("devuelve el texto sin enviar nada", async () => {
    withMessages({ direction: "in", body: "¿Precio?" });
    expect(await draftReply("c1")).toEqual({ text: "Hola", warning: null });
  });

  it("si la IA duda, igual hay borrador pero con aviso", async () => {
    withMessages({ direction: "in", body: "Voy a reclamar" });
    generateBotReply.mockResolvedValue({ reply: "Lamentamos lo ocurrido", escalate: true, escalateReason: "Es un reclamo" });
    expect(await draftReply("c1")).toEqual({ text: "Lamentamos lo ocurrido", warning: "Es un reclamo" });
  });

  it("si el último mensaje es nuestro, pide retomar la charla; siempre empieza y termina con un turno del cliente", async () => {
    withMessages({ direction: "out", body: "Hola" }, { direction: "in", body: "¿Precio?" }, { direction: "out", body: "$ 100" });
    await draftReply("c1");
    const { transcript } = generateBotReply.mock.calls[0][0];
    expect(transcript[0].role).toBe("user");
    expect(transcript.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("todavía no contestó") });
  });

  it("sin mensajes no llama a la IA", async () => {
    withMessages();
    await expect(draftReply("c1")).rejects.toThrow();
    expect(generateBotReply).not.toHaveBeenCalled();
  });
});
