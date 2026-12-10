import { describe, it, expect } from "vitest";
import { clientTurnText, directReceiptReply, mediaTurnText } from "@/lib/whatsapp/attachments/turn";
import { locationText, UNSUPPORTED_TEXT } from "@/lib/whatsapp/special-messages";
import { parseInboundEvent } from "@/lib/whatsapp/chakra";

const now = new Date("2026-12-10T17:40:00Z");
const receiptAnalysis = {
  readable: true,
  kind: "payment_receipt",
  description: "Comprobante de transferencia",
  receipt: {
    amount: 105000, currency: "ARS", date: "2026-12-10", time: "14:32", bank: "Mercado Pago",
    payerName: null, payeeName: null, payeeAccount: null, operationNumber: "1",
  },
  check: { verdict: "match", matches: ["monto = seña del 30%"], problems: [], clientProblems: [], expected: null },
};

describe("mediaTurnText", () => {
  it("audios y videos: el bot no los puede ver y pide otra forma", () => {
    expect(mediaTurnText({ kind: "audio", mimeType: "audio/ogg" }, { suggestReply: false, now })).toContain("Pedile que lo escriba");
    expect(mediaTurnText({ kind: "document", mimeType: "application/zip", fileName: "x.zip" }, { suggestReply: false, now })).toContain(
      "Pedile una foto o un PDF",
    );
  });

  it("un comprobante sin contestar trae la respuesta sugerida; uno ya contestado no", () => {
    const media = { kind: "image", mimeType: "image/jpeg", analysis: receiptAnalysis };
    expect(mediaTurnText(media, { suggestReply: true, now })).toContain("Respuesta sugerida para el comprobante");
    expect(mediaTurnText(media, { suggestReply: false, now })).not.toContain("Respuesta sugerida");
  });

  it("clientTurnText junta el adjunto con lo que escribió", () => {
    const text = clientTurnText({ body: "te paso la seña", media: { kind: "image", mimeType: "image/jpeg", analysis: receiptAnalysis } }, { suggestReply: false, now });
    expect(text.endsWith("te paso la seña")).toBe(true);
  });
});

describe("ubicaciones", () => {
  it("con dirección la usa; solo el pin lo dice para pedir la dirección escrita", () => {
    expect(locationText({ latitude: -32.89, longitude: -68.84, name: "Hotel Diplomatic", address: "Belgrano 1041" })).toBe(
      "📍 Ubicación: Hotel Diplomatic, Belgrano 1041 — https://maps.google.com/?q=-32.89,-68.84",
    );
    expect(locationText({ latitude: -32.89, longitude: -68.84 })).toContain("solo el pin, sin dirección escrita");
  });

  it("el webhook guarda la ubicación y la ubicación en tiempo real como texto", () => {
    const payload = (message: Record<string, unknown>) => ({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                contacts: [{ profile: { name: "Ana" }, wa_id: "5492610000000" }],
                messages: [{ from: "5492610000000", id: "wamid.1", timestamp: "1797000000", ...message }],
              },
            },
          ],
        },
      ],
    });
    const [pin] = parseInboundEvent(payload({ type: "location", location: { latitude: -32.89, longitude: -68.84 } }));
    expect(pin.text).toContain("📍 Ubicación");
    const [live] = parseInboundEvent(payload({ type: "unsupported" }));
    expect(live.text).toBe(UNSUPPORTED_TEXT);
  });
});

describe("directReceiptReply", () => {
  const pdf = { kind: "document", mimeType: "application/pdf", fileName: "comprobante.pdf", analysis: receiptAnalysis };
  const opts = { escalationWords: ["cancelar", "reembolso"], now };

  it("un comprobante solo (foto o PDF) va con el texto aprobado, sin modelo", () => {
    expect(directReceiptReply([{ body: null, media: pdf }], opts)).toMatch(/^Recibí tu comprobante de .*105\.000 del 10\/12, lo veo bien 👌/);
    expect(directReceiptReply([{ body: "Hola, te paso el comprobante", media: null }, { body: "", media: pdf }], opts)).toContain(
      "lo veo bien",
    );
  });

  it("si además pregunta algo, toca un tema de derivación o manda otro adjunto, contesta el modelo", () => {
    expect(directReceiptReply([{ body: "¿a qué hora retiro?", media: pdf }], opts)).toBeNull();
    expect(directReceiptReply([{ body: "quiero cancelar", media: null }, { body: null, media: pdf }], opts)).toBeNull();
    expect(directReceiptReply([{ body: null, media: pdf }, { body: null, media: pdf }], opts)).toBeNull();
    expect(directReceiptReply([{ body: "hola", media: null }], opts)).toBeNull();
    const photo = { kind: "image", mimeType: "image/jpeg", analysis: { readable: true, kind: "vehicle_photo", description: "Un auto", receipt: null } };
    expect(directReceiptReply([{ body: null, media: photo }], opts)).toBeNull();
  });
});
