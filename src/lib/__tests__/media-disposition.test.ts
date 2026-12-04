import { describe, it, expect } from "vitest";
import { mediaContentDisposition } from "@/lib/media-disposition";

describe("mediaContentDisposition", () => {
  it("muestra en el navegador fotos, audios, videos y PDF", () => {
    for (const type of ["image/jpeg", "audio/ogg; codecs=opus", "video/mp4", "application/pdf"]) {
      expect(mediaContentDisposition(type, false, null)).toBeNull();
    }
  });

  it("descarga lo que podría ejecutar scripts con la sesión del empleado", () => {
    for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml", "application/octet-stream"]) {
      expect(mediaContentDisposition(type, false, null)).toBe("attachment");
    }
  });

  it("con nombre, lo codifica y no deja inyectar headers ni rutas", () => {
    expect(mediaContentDisposition("application/pdf", true, "CV José (1).pdf")).toBe(
      "attachment; filename*=UTF-8''CV%20Jos%C3%A9%20%281%29.pdf",
    );
    expect(mediaContentDisposition("application/pdf", true, "../a\r\nX: 1")).not.toMatch(/[\r\n/]/);
  });
});
