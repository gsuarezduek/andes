import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, generateBotReply, sendBotTextMessage } = vi.hoisted(() => ({
  prismaMock: {
    whatsAppBotConfig: { findUnique: vi.fn() },
    whatsAppConversation: { findUnique: vi.fn(), updateMany: vi.fn() },
    paymentMethod: { findMany: vi.fn().mockResolvedValue([]) },
    whatsAppMessage: { findFirst: vi.fn(), findMany: vi.fn() },
  },
  generateBotReply: vi.fn(),
  sendBotTextMessage: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/whatsapp/send", () => ({ sendBotTextMessage }));
vi.mock("@/lib/whatsapp/bot/reply", () => ({ generateBotReply }));
vi.mock("@/lib/llm-usage/record", () => ({ recordLlmUsage: vi.fn() }));
vi.mock("@/lib/whatsapp/bot/gate", () => ({ botGate: () => "respond" }));
vi.mock("@/lib/whatsapp/bot/schedule", () => ({ isWithinBotSchedule: () => true }));
vi.mock("@/lib/whatsapp/conversations", () => ({ applyAutoStatus: vi.fn() }));
vi.mock("@/lib/whatsapp/bot/context", async (original) => ({
  ...(await original<object>()),
  buildReplyInput: async (_config: unknown, _conversation: unknown, transcript: unknown) => ({ contextLine: "ctx", transcript }),
}));

import { maybeRespondWithBot } from "@/lib/whatsapp/bot/respond";

/** Mensajes en orden cronológico (la consulta real los trae al revés). */
const withMessages = (...messages: { direction: "in" | "out"; body: string | null }[]) =>
  prismaMock.whatsAppMessage.findMany.mockResolvedValue(messages.map((m) => ({ ...m, media: null })).reverse());

describe("maybeRespondWithBot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.whatsAppBotConfig.findUnique.mockResolvedValue({
      enabled: true,
      trainingPhones: [],
      escalationWords: [],
      handoffMessage: null,
      onlyNewConversations: false,
    });
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ id: "c1", phoneE164: "+5491100000000", category: null });
    generateBotReply.mockResolvedValue({ reply: "Hola, ¿en qué fechas?", escalate: false, outcome: "none" });
  });

  it("contesta cuando lo último es del cliente, con una charla que empieza y termina con un turno del cliente", async () => {
    withMessages({ direction: "out", body: "Bienvenido" }, { direction: "in", body: "¿Precio?" });
    await maybeRespondWithBot("c1");
    const transcript = generateBotReply.mock.calls[0][0].transcript as { role: string }[];
    expect(transcript[0].role).toBe("user");
    expect(transcript.at(-1)!.role).toBe("user");
    expect(sendBotTextMessage).toHaveBeenCalledWith("c1", "Hola, ¿en qué fechas?");
  });

  it("si alguien ya contestó mientras esperaba, no llama a la IA ni manda nada", async () => {
    withMessages({ direction: "in", body: "¿Precio?" }, { direction: "out", body: "$ 100" });
    await maybeRespondWithBot("c1");
    expect(generateBotReply).not.toHaveBeenCalled();
    expect(sendBotTextMessage).not.toHaveBeenCalled();
  });

  it("no manda una respuesta vacía", async () => {
    withMessages({ direction: "in", body: "Gracias" });
    generateBotReply.mockResolvedValue({ reply: "  ", escalate: false, outcome: "none" });
    await maybeRespondWithBot("c1");
    expect(sendBotTextMessage).not.toHaveBeenCalled();
  });
});
