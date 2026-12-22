import { describe, expect, it } from "vitest";
import { desiredWebFx, parseNoticeDays, parseWebFxPayload, sameWebFx, type WebFxInput } from "../web-fx";

const base: WebFxInput = {
  publishEnabled: true,
  publishStatus: "ok",
  publishedRate: 1705,
  currentRate: 1730,
  noticeEnabled: true,
  noticeDays: 30,
  sent: null,
};

describe("desiredWebFx", () => {
  it("con los precios publicados usa el dólar de la publicación, no el de hoy", () => {
    expect(desiredWebFx(base)).toEqual({ rate: 1705, noticeEnabled: true, noticeDays: 30 });
  });

  it("sin publicar usa el dólar de hoy y nunca manda el aviso", () => {
    expect(desiredWebFx({ ...base, publishEnabled: false, publishStatus: "idle" })).toEqual({
      rate: 1730,
      noticeEnabled: false,
      noticeDays: 30,
    });
  });

  it("mientras se republica o falló, la web sigue con el dólar que tenía", () => {
    const sent = { rate: 1650, noticeEnabled: true, noticeDays: 30 };
    for (const publishStatus of ["pending", "error"] as const) {
      expect(desiredWebFx({ ...base, publishStatus, publishedRate: 1705, sent })?.rate).toBe(1650);
    }
    // Primera publicación todavía sin mandar nada a la web.
    expect(desiredWebFx({ ...base, publishStatus: "pending", sent: null })?.rate).toBe(1705);
  });

  it("restaurada (apagada) vuelve al dólar de hoy", () => {
    expect(desiredWebFx({ ...base, publishEnabled: false, publishStatus: "idle", sent: { rate: 1705, noticeEnabled: true, noticeDays: 30 } })).toEqual({
      rate: 1730,
      noticeEnabled: false,
      noticeDays: 30,
    });
  });

  it("sin dólar no manda nada", () => {
    expect(desiredWebFx({ ...base, publishEnabled: false, publishStatus: "idle", currentRate: null })).toBeNull();
    expect(desiredWebFx({ ...base, publishedRate: null, currentRate: null })).toBeNull();
  });
});

describe("sameWebFx / parseWebFxPayload", () => {
  it("compara dólar, aviso y días", () => {
    const a = { rate: 1705, noticeEnabled: true, noticeDays: 30 };
    expect(sameWebFx(a, { ...a })).toBe(true);
    expect(sameWebFx(a, { ...a, rate: 1705.5 })).toBe(false);
    expect(sameWebFx(a, { ...a, noticeDays: 31 })).toBe(false);
    expect(sameWebFx(a, null)).toBe(false);
    expect(sameWebFx(null, null)).toBe(true);
  });

  it("lee lo guardado en JSON y descarta lo inválido", () => {
    expect(parseWebFxPayload({ rate: "1705.50", noticeEnabled: true, noticeDays: 30 })).toEqual({
      rate: 1705.5,
      noticeEnabled: true,
      noticeDays: 30,
    });
    expect(parseWebFxPayload({ rate: 0, noticeEnabled: true, noticeDays: 30 })).toBeNull();
    expect(parseWebFxPayload(null)).toBeNull();
    expect(parseWebFxPayload("x")).toBeNull();
  });
});

describe("parseNoticeDays", () => {
  it("acepta enteros de 1 a 365", () => {
    expect(parseNoticeDays("30")).toEqual({ value: 30 });
    expect(parseNoticeDays(" 45 ")).toEqual({ value: 45 });
    expect(parseNoticeDays(365)).toEqual({ value: 365 });
  });
  it("rechaza el resto", () => {
    for (const v of ["0", "366", "3,5", "", "-2", "treinta"]) expect("error" in parseNoticeDays(v)).toBe(true);
  });
});
