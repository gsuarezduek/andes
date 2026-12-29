import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { makeThumb, THUMB_MAX_DIM } from "@/lib/media-thumb";
import { mediaMaxAge, thumbUrl } from "@/lib/media-url";

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } });

describe("makeThumb", () => {
  it("achica una foto a WebP y mantiene la proporción", async () => {
    const out = await makeThumb(await photo(1600, 1200).jpeg().toBuffer(), "image/jpeg");
    const meta = await sharp(out!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", THUMB_MAX_DIM, 360]);
  });

  it("respeta la orientación con la que se sacó la foto", async () => {
    const input = await photo(1600, 1200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const meta = await sharp((await makeThumb(input, "image/jpeg"))!).metadata();
    expect([meta.width, meta.height]).toEqual([360, THUMB_MAX_DIM]);
  });

  it("no agranda una foto chica", async () => {
    const meta = await sharp((await makeThumb(await photo(100, 80).png().toBuffer(), "image/png"))!).metadata();
    expect(meta.width).toBe(100);
  });

  it("sin foto o con un archivo roto devuelve null (se sirve el original)", async () => {
    expect(await makeThumb(Buffer.from("%PDF-1.4"), "application/pdf")).toBeNull();
    expect(await makeThumb(Buffer.from("roto"), "image/jpeg")).toBeNull();
  });
});

describe("links y guardado en el navegador", () => {
  it("la miniatura es otra dirección que el original", () => {
    expect(thumbUrl("uploads/a/photos/b.jpg")).toBe("/api/media?key=uploads%2Fa%2Fphotos%2Fb.jpg&thumb=1");
  });

  it("una semana solo lo que nunca se reescribe; documentos, firmas y actas, una hora", () => {
    for (const k of ["uploads/a/photos/b.jpg", "uploads/a/damages/b.jpg", "uploads/a/videos/b.webm", "whatsapp/x.jpg"])
      expect(mediaMaxAge(k)).toBe(604800);
    for (const k of ["uploads/a/documents/b.jpg", "uploads/a/signature.png", "actas/x.pdf", "actas/rooms/x.pdf"])
      expect(mediaMaxAge(k)).toBe(3600);
  });
});
