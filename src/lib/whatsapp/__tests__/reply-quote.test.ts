import { describe, it, expect, vi, afterEach } from "vitest";
import { quoteAuthor, quoteText } from "@/lib/whatsapp/reply-quote";
import { parseInboundEvent, parseOutboundEchoEvents, sendSessionTextMessage, sendMediaByLink } from "@/lib/whatsapp/chakra";

const account = { phoneNumberId: "PN", pluginId: "PL", accessToken: "T" };

function messagesPayload(field: string, key: "messages" | "message_echoes", message: object) {
  return { entry: [{ changes: [{ field, value: { [key]: [message] } }] }] };
}

describe("quoteAuthor / quoteText (v240)", () => {
  it("nombra a quién se cita como en el pie de cada mensaje", () => {
    expect(quoteAuthor({ direction: "in", body: "hola" })).toBe("Cliente");
    expect(quoteAuthor({ direction: "out", body: "x", sentByBot: true })).toBe("🤖 Bot");
    expect(quoteAuthor({ direction: "out", body: "x", sentViaApp: true })).toBe("📱 WhatsApp");
    expect(quoteAuthor({ direction: "out", body: "x", sentByName: "Ana" })).toBe("Ana");
    expect(quoteAuthor({ direction: "out", body: "x" })).toBe("Nosotros");
  });

  it("junta adjunto y texto en una línea y la recorta", () => {
    expect(quoteText({ direction: "in", body: "el\n\ncomprobante", media: { kind: "image", mimeType: "image/jpeg" } })).toBe(
      "📷 Foto · el comprobante",
    );
    expect(quoteText({ direction: "out", body: null, viaTemplate: true, templateName: "retomar" })).toBe("Plantilla: retomar");
    expect(quoteText({ direction: "in", body: null })).toBe("Mensaje");
    expect(quoteText({ direction: "in", body: "a".repeat(50) }, 10)).toBe(`${"a".repeat(9)}…`);
  });
});

describe("cita en el webhook (v240)", () => {
  it("lee el mensaje que citó el cliente", () => {
    const [event] = parseInboundEvent(
      messagesPayload("messages", "messages", {
        from: "5492611111111",
        id: "wamid.IN",
        timestamp: "1788703888",
        type: "text",
        text: { body: "ese mismo" },
        context: { from: "5492612306787", id: "wamid.OURS" },
      }),
    );
    expect(event).toMatchObject({ waMessageId: "wamid.IN", text: "ese mismo", replyToWaId: "wamid.OURS" });
  });

  it("sin cita no agrega nada", () => {
    const [event] = parseInboundEvent(
      messagesPayload("messages", "messages", { from: "1", id: "wamid.A", timestamp: "1", type: "text", text: { body: "x" } }),
    );
    expect(event).not.toHaveProperty("replyToWaId");
  });

  it("lee la cita de un eco de la app", () => {
    const [event] = parseOutboundEchoEvents(
      messagesPayload("smb_message_echoes", "message_echoes", {
        from: "5492612306787",
        to: "5492611111111",
        id: "wamid.ECHO",
        timestamp: "1",
        type: "text",
        text: { body: "sí" },
        context: { id: "wamid.IN" },
      }),
    );
    expect(event).toMatchObject({ waMessageId: "wamid.ECHO", replyToWaId: "wamid.IN" });
  });
});

describe("envío con cita (v240)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch() {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ _data: { whatsappMessageId: "wamid.NEW" } })));
    vi.stubGlobal("fetch", fetchMock);
    return () => JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
  }

  it("manda el context.message_id en un texto", async () => {
    const body = stubFetch();
    await sendSessionTextMessage(account, "+5492611111111", "hola", "wamid.Q");
    expect(body()).toMatchObject({ context: { message_id: "wamid.Q" }, type: "text", text: { body: "hola" } });
  });

  it("sin cita no manda context", async () => {
    const body = stubFetch();
    await sendSessionTextMessage(account, "+5492611111111", "hola");
    expect(body()).not.toHaveProperty("context");
  });

  it("manda el context.message_id en un adjunto", async () => {
    const body = stubFetch();
    await sendMediaByLink(account, "+5492611111111", { waType: "image", mediaUrl: "https://x/y.jpg" }, "wamid.Q");
    expect(body()).toMatchObject({ context: { message_id: "wamid.Q" }, type: "image", image: { link: "https://x/y.jpg" } });
  });
});
