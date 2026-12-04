import { describe, it, expect } from "vitest";
import { messagePreview } from "@/lib/whatsapp/message-preview";

const media = (kind: string, mimeType: string, fileName?: string) => ({ body: null, media: { kind, mimeType, fileName } });

describe("messagePreview", () => {
  it("distingue el tipo de adjunto", () => {
    expect(messagePreview(media("image", "image/jpeg"))).toBe("📷 Foto");
    expect(messagePreview(media("audio", "audio/ogg; codecs=opus"))).toBe("🎤 Audio");
    expect(messagePreview(media("document", "application/pdf", "cv.pdf"))).toBe("📄 PDF · cv.pdf");
    expect(messagePreview(media("document", "application/zip"))).toBe("📎 Documento");
  });

  it("prefiere el texto que acompaña al adjunto", () => {
    expect(messagePreview({ ...media("image", "image/jpeg"), body: "mirá" })).toBe("📷 Foto · mirá");
  });

  it("sin texto ni adjunto, avisa en vez de mostrar un guion", () => {
    expect(messagePreview({ body: null, media: null })).toBe("📎 Adjunto no disponible");
    expect(messagePreview({ body: null, media: null, viaTemplate: true, templateName: "reabrir" })).toBe("Plantilla: reabrir");
  });
});
