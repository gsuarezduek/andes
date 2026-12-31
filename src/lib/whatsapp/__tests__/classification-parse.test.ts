import { describe, it, expect } from "vitest";
import {
  buildTranscript,
  courtesyKind,
  isClosingCourtesy,
  isPlainCourtesy,
  mergeInquiry,
  parseClassification,
  type InquiryData,
} from "@/lib/whatsapp/classification-parse";
import { detectSource } from "@/lib/whatsapp/source";
import { cleanInboxPatch, inboxSettings } from "@/lib/whatsapp/inbox-settings";

const TODAY = "2026-12-04";
const EMPTY: InquiryData = {
  startDate: null,
  endDate: null,
  pickupTime: null,
  returnTime: null,
  pickupPlace: null,
  returnPlace: null,
  passengers: null,
  carCategory: null,
  extras: [],
};

describe("parseClassification", () => {
  it("toma los datos válidos", () => {
    const r = parseClassification(
      {
        category: "new_booking",
        startDate: "2026-12-10",
        endDate: "2026-12-15",
        pickupTime: "14:00",
        pickupPlace: " Aeropuerto ",
        passengers: 4,
        extras: ["silla de bebé", "silla de bebé", 3],
        source: "instagram",
      },
      TODAY,
    );
    expect(r.category).toBe("new_booking");
    expect(r.source).toBe("instagram");
    expect(r.inquiry).toEqual({
      ...EMPTY,
      startDate: "2026-12-10",
      endDate: "2026-12-15",
      pickupTime: "14:00",
      pickupPlace: "Aeropuerto",
      passengers: 4,
      extras: ["silla de bebé"],
    });
  });

  it("descarta lo que no cierra: fechas pasadas, invertidas o inexistentes, horas y cantidades raras", () => {
    const r = parseClassification(
      { category: "unclear", startDate: "2025-12-10", endDate: "2026-02-31", pickupTime: "25:00", passengers: 200 },
      TODAY,
    );
    expect(r).toEqual({ category: null, courtesyOnly: false, source: null, inquiry: EMPTY });
    expect(parseClassification({ source: "repeat_customer", courtesyOnly: true }, TODAY)).toMatchObject({ source: null, courtesyOnly: true });
    expect(parseClassification({ startDate: "2026-12-10", endDate: "2026-12-08" }, TODAY).inquiry.endDate).toBeNull();
    expect(parseClassification(null, TODAY).category).toBeNull();
    // "Equipo" lo pone solo una persona (v231).
    expect(parseClassification({ category: "team" }, TODAY).category).toBeNull();
  });
});

describe("mergeInquiry", () => {
  const prev = { ...EMPTY, startDate: "2026-12-10", endDate: "2026-12-15", passengers: 4, extras: ["alzador"] };

  it("lo que el modelo no encontró no borra lo que ya había", () => {
    expect(mergeInquiry(prev, { ...EMPTY, pickupTime: "09:00" })).toEqual({ ...prev, pickupTime: "09:00" });
  });

  it("al cambiar el retiro no deja una devolución anterior", () => {
    expect(mergeInquiry(prev, { ...EMPTY, startDate: "2026-12-20" })).toMatchObject({ startDate: "2026-12-20", endDate: null });
    expect(mergeInquiry(prev, { ...EMPTY, startDate: "2026-12-12" })).toMatchObject({ endDate: "2026-12-15" });
  });
});

describe("isClosingCourtesy", () => {
  it("'gracias' después de una respuesta nuestra", () => {
    expect(isClosingCourtesy({ courtesyOnly: true, lastOutboundBody: "¡Listo!", hasOpenState: false })).toBe(true);
  });

  it("nunca si lo último nuestro fue una pregunta, si no hubo respuesta o si hay algo abierto", () => {
    expect(isClosingCourtesy({ courtesyOnly: true, lastOutboundBody: "¿Te lo reservo?", hasOpenState: false })).toBe(false);
    expect(isClosingCourtesy({ courtesyOnly: true, lastOutboundBody: null, hasOpenState: false })).toBe(false);
    expect(isClosingCourtesy({ courtesyOnly: true, lastOutboundBody: "Listo", hasOpenState: true })).toBe(false);
    expect(isClosingCourtesy({ courtesyOnly: false, lastOutboundBody: "Listo", hasOpenState: false })).toBe(false);
  });
});

describe("courtesyKind (v307)", () => {
  it.each(["gracias", "Muchas gracias!", "¡Mil gracias! 🙏🏽", "Muchísimas gracias", "thank you", "❤️"])("%s → gracias", (t) => {
    expect(courtesyKind(t)).toBe("thanks");
  });
  it.each(["ok", "Ok, gracias", "Dale!", "👍🏻", "Bárbaro, muchas gracias", "listo ✅"])("%s → ok", (t) => {
    expect(courtesyKind(t)).toBe("ack");
  });
  it.each(["", "...", null, "no gracias", "gracias, y el seguro?", "ok?", "sí", "hola", "ok mañana", "ok 10", "😡", "gracias 😡"])(
    "%s → lo lee la IA",
    (t) => {
      expect(courtesyKind(t)).toBeNull();
    },
  );
});

describe("isPlainCourtesy (v307)", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 4, 15, min));
  const m = (direction: "in" | "out", body: string | null, min: number, media: { kind: string; mimeType: string } | null = null) => ({
    direction, body, createdAt: at(min), media,
  });
  const done = { classifiedAt: at(0), negotiating: false };
  const ask = m("in", "¿a qué hora abren?", 0);

  it("«gracias» u «ok» después de una respuesta nuestra", () => {
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "gracias", 2)], done)).toBe(true);
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "ok", 2), m("in", "gracias", 3)], done)).toBe(true);
  });

  it("también si el bot ya le contestó mientras esperábamos", () => {
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "gracias", 2), m("out", "¿Algo más?", 3)], done)).toBe(true);
  });

  it("no si puede estar aceptando algo", () => {
    expect(isPlainCourtesy([ask, m("out", "¿Te lo reservo?", 1), m("in", "gracias", 2)], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "¿Te lo reservo?", 1), m("out", "Avisame", 2), m("in", "ok", 3)], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "Extenderlo sale $50.000", 1), m("in", "dale", 2)], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "dale", 2)], { ...done, negotiating: true })).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "gracias", 2), m("out", "¿Te lo reservo?", 3), m("in", "ok", 4)], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", null, 1), m("in", "ok", 2)], done)).toBe(false);
  });

  it("«gracias» sí vale durante una negociación o con un precio", () => {
    expect(isPlainCourtesy([ask, m("out", "Sale $50.000", 1), m("in", "gracias", 2)], { ...done, negotiating: true })).toBe(true);
  });

  it("no si queda algo sin leer o sin contestar, o el chat nunca se analizó", () => {
    expect(isPlainCourtesy([ask, m("in", "gracias", 2)], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "llego tarde", 2), m("in", "gracias", 3)], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "gracias", 2, { kind: "image", mimeType: "image/png" })], done)).toBe(false);
    expect(isPlainCourtesy([ask, m("out", "A las 9", 1), m("in", "gracias", 2)], { ...done, classifiedAt: null })).toBe(false);
    expect(isPlainCourtesy([m("in", "gracias", 2)], done)).toBe(false);
  });
});

it("buildTranscript distingue quién habla y describe los adjuntos", () => {
  const at = new Date("2026-12-04T15:00:00Z");
  const text = buildTranscript([
    { direction: "in", body: null, createdAt: at, media: { kind: "document", mimeType: "application/pdf", fileName: "cv.pdf" } },
    { direction: "out", body: "Hola", createdAt: at, media: null },
  ]);
  expect(text).toMatch(/^CLIENTE \(.*\): \[📄 PDF "cv\.pdf"\]\nNOSOTROS \(.*\): Hola$/);
});

describe("detectSource", () => {
  it("por el anuncio o por el texto del primer mensaje", () => {
    expect(detectSource("Hola", { sourceUrl: "https://www.instagram.com/p/x" })).toBe("instagram");
    expect(detectSource("Hola", { sourceUrl: "https://fb.me/abc" })).toBe("facebook");
    expect(detectSource("Los encontré en Google", undefined)).toBe("google");
    expect(detectSource("Vengo de la página web", undefined)).toBe("website");
    expect(detectSource("te paso la ubicación de google maps", undefined)).toBeNull();
    expect(detectSource(undefined, undefined)).toBeNull();
  });
});

describe("cleanInboxPatch", () => {
  const current = inboxSettings({
    classifyEnabled: true,
    autoReadCourtesy: false,
    alertWords: ["abogado"],
    slaMinutes: 120,
    businessOpenHour: 9,
    businessCloseHour: 20,
    autoCloseInactive: false,
  });

  it("cambia solo lo pedido y mantiene el cierre después de la apertura", () => {
    expect(cleanInboxPatch(current, { autoReadCourtesy: true })).toEqual({ ...current, autoReadCourtesy: true });
    expect(cleanInboxPatch(current, { businessOpenHour: 21 })).toMatchObject({ businessOpenHour: 21, businessCloseHour: 22 });
    expect(cleanInboxPatch(current, { slaMinutes: 0, alertWords: [" a ", "a", ""] })).toMatchObject({ slaMinutes: 5, alertWords: ["a"] });
  });
});
