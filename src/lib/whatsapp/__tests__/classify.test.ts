import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, create } = vi.hoisted(() => ({
  prismaMock: {
    whatsAppBotConfig: { upsert: vi.fn() },
    whatsAppConversation: { findUnique: vi.fn(), updateMany: vi.fn() },
    paymentMethod: { findMany: vi.fn() },
    whatsAppInquiry: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    rental: { findFirst: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([]),
  },
  create: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/llm-key", () => ({ hasLlmKey: async () => true }));
vi.mock("@/lib/llm-usage/record", () => ({ recordMessageUsage: vi.fn() }));
vi.mock("@/lib/competitor-prices/llm", () => ({ client: () => ({ messages: { create } }) }));

import { classifyConversation } from "@/lib/whatsapp/classify";

const inboundAt = new Date("2026-12-04T15:00:00Z");
const msg = (direction: "in" | "out", body: string, createdAt: Date, extra = {}) => ({
  direction, body, createdAt, media: null, sentByBot: false, viaTemplate: false, ...extra,
});
const chat = (messages: unknown[], extra = {}) => ({
  id: "c1", phoneE164: "+5492610000000", category: null, categoryManual: false, classifiedAt: null, alertAt: null,
  handledAt: null, source: null, sourceManual: false, rentalId: null, transferredAt: null, followUpAt: null, followUpByTeam: false,
  status: "new", urgentAt: null, courtesyOnly: false,
  confirmedAt: null, lastReadAt: null, lastOutboundAt: null, lastInboundAt: inboundAt, messages, ...extra,
});
const answer = (input: unknown) => create.mockResolvedValue({ content: [{ type: "tool_use", input }] });
const written = () => prismaMock.whatsAppConversation.updateMany.mock.calls[0][0].data;

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.whatsAppBotConfig.upsert.mockResolvedValue({ classifyEnabled: true, autoReadCourtesy: true, alertWords: ["abogado"] });
  prismaMock.whatsAppConversation.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.whatsAppInquiry.findFirst.mockResolvedValue(null);
  prismaMock.rental.findFirst.mockResolvedValue(null);
  prismaMock.paymentMethod.findMany.mockResolvedValue([]);
});

describe("classifyConversation", () => {
  it("una consulta abre la ficha con lo que dijo el cliente", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(chat([msg("in", "quiero un auto", inboundAt)]));
    answer({ category: "new_booking", passengers: 4 });
    await classifyConversation("c1");
    expect(written()).toMatchObject({ category: "new_booking", classifiedAt: inboundAt });
    expect(prismaMock.whatsAppInquiry.create.mock.calls[0][0].data).toMatchObject({ conversationId: "c1", passengers: 4 });
  });

  it("no gasta una llamada si ya se analizó el último mensaje", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(chat([], { classifiedAt: inboundAt }));
    await classifyConversation("c1");
    expect(create).not.toHaveBeenCalled();
  });

  it("la etiqueta puesta a mano no se toca, y un CV marcado a mano no abre consulta", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
      chat([msg("in", "hola", inboundAt)], { category: "job", categoryManual: true }),
    );
    answer({ category: "new_booking" });
    await classifyConversation("c1");
    expect(written()).not.toHaveProperty("category");
    expect(prismaMock.whatsAppInquiry.create).not.toHaveBeenCalled();
  });

  it("un chat interno (Equipo a mano) no se analiza con la IA: solo se marca como visto", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
      chat([msg("in", "mañana llego tarde, abogado", inboundAt)], { category: "team", categoryManual: true }),
    );
    await classifyConversation("c1");
    expect(create).not.toHaveBeenCalled();
    expect(written()).toEqual({ classifiedAt: inboundAt });
    expect(prismaMock.whatsAppInquiry.create).not.toHaveBeenCalled();
  });

  it("el teléfono de un proveedor de Caja lo vuelve interno sin llamar a la IA (v241)", async () => {
    prismaMock.paymentMethod.findMany.mockResolvedValue([
      { id: "p1", name: "Gomería Pérez", ownership: "provider", whatsappPhone: "0261 15 000-0000", parent: null },
    ]);
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(chat([msg("in", "te paso el presupuesto", inboundAt)]));
    await classifyConversation("c1");
    expect(create).not.toHaveBeenCalled();
    const writes = prismaMock.whatsAppConversation.updateMany.mock.calls.map((c) => c[0].data);
    expect(writes[0]).toEqual({ category: "vendor", categoryManual: true });
    expect(writes.at(-1)).toEqual({ classifiedAt: inboundAt });
  });

  it("marca leída la cortesía solo si lo último nuestro no fue una pregunta", async () => {
    const before = new Date(inboundAt.getTime() - 60_000);
    answer({ category: "other", courtesyOnly: true });
    for (const [body, read] of [["Abrimos a las 9", true], ["¿Te lo reservo?", false]] as const) {
      prismaMock.whatsAppConversation.updateMany.mockClear();
      prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
        chat([msg("in", "ok", inboundAt), msg("out", body, before)], { lastOutboundAt: before }),
      );
      await classifyConversation("c1");
      expect("handledAt" in written()).toBe(read);
    }
  });

  it("un «gracias» en un chat ya analizado no llama a la IA y conserva el tema (v307)", async () => {
    const before = new Date(inboundAt.getTime() - 60_000);
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
      chat([msg("in", "Muchas gracias!! 🙏🏻", inboundAt), msg("out", "Te esperamos en la oficina", before)], {
        category: "booking_change", status: "confirmed", classifiedAt: new Date(before.getTime() - 60_000), lastOutboundAt: before,
      }),
    );
    await classifyConversation("c1");
    expect(create).not.toHaveBeenCalled();
    expect(written()).toMatchObject({ classifiedAt: inboundAt, courtesyOnly: true, handledAt: inboundAt });
    expect(written()).not.toHaveProperty("category");
    expect(prismaMock.whatsAppInquiry.create).not.toHaveBeenCalled();
  });

  it("un «dale» mientras se negocia una reserva lo lee la IA, con Haiku 5.5 (v307)", async () => {
    const before = new Date(inboundAt.getTime() - 60_000);
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
      chat([msg("in", "dale", inboundAt), msg("out", "Te lo puedo guardar hasta mañana", before)], {
        category: "new_booking", status: "quoted", classifiedAt: new Date(before.getTime() - 60_000), lastOutboundAt: before,
      }),
    );
    answer({ category: "new_booking", courtesyOnly: false });
    await classifyConversation("c1");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].model).toBe("claude-haiku-5-5");
    expect(written()).toMatchObject({ courtesyOnly: false });
  });

  it("marca la alerta de un chat viejo que solo contestó el bot, no la que ya atendió una persona", async () => {
    const before = new Date(inboundAt.getTime() - 60_000);
    answer({ category: "claim" });
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
      chat([msg("out", "hola", inboundAt, { sentByBot: true }), msg("in", "llamo a mi abogado", before)]),
    );
    await classifyConversation("c1");
    expect(written()).toMatchObject({ alertTerm: "abogado", alertAt: before });

    prismaMock.whatsAppConversation.updateMany.mockClear();
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(
      chat([msg("out", "ya lo vemos", inboundAt), msg("in", "llamo a mi abogado", before)]),
    );
    await classifyConversation("c1");
    expect(written()).not.toHaveProperty("alertAt");
  });

  it("si entró otro mensaje mientras pensaba, no abre consulta con datos viejos", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(chat([msg("in", "hola", inboundAt)]));
    prismaMock.whatsAppConversation.updateMany.mockResolvedValue({ count: 0 });
    answer({ category: "new_booking" });
    await classifyConversation("c1");
    expect(prismaMock.whatsAppInquiry.create).not.toHaveBeenCalled();
  });
});
