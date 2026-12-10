import { describe, it, expect } from "vitest";
import {
  autoStatusFromFacts,
  followUpActive,
  mentionsPrice,
  nextAutoStatus,
  rentalCountsAsConfirmed,
  transferActive,
  triageRank,
  urgency,
} from "@/lib/whatsapp/labels";

const d = (s: string) => new Date(s);

describe("nextAutoStatus", () => {
  it("solo avanza: Nuevo → Cotizado → A confirmar → Confirmado", () => {
    expect(nextAutoStatus("new", false, "quoted")).toBe("quoted");
    expect(nextAutoStatus("quoted", false, "to_confirm")).toBe("to_confirm");
    expect(nextAutoStatus("to_confirm", false, "quoted")).toBeNull();
    expect(nextAutoStatus("confirmed", false, "to_confirm")).toBeNull();
    expect(nextAutoStatus("quoted", false, "quoted")).toBeNull();
  });

  it("Perdido cuenta como Nuevo: si el cliente vuelve y le cotizamos, avanza", () => {
    expect(nextAutoStatus("lost", false, "quoted")).toBe("quoted");
  });

  it("no pisa un estado puesto a mano, salvo Confirmado desde la reserva", () => {
    expect(nextAutoStatus("new", true, "quoted")).toBeNull();
    expect(nextAutoStatus("lost", true, "confirmed")).toBeNull();
    expect(nextAutoStatus("lost", true, "confirmed", { fromRental: true })).toBe("confirmed");
  });
});

it("mentionsPrice reconoce montos en pesos y dólares", () => {
  expect(mentionsPrice("Te queda en $ 45.000 los 3 días")).toBe(true);
  expect(mentionsPrice("Son USD 120")).toBe(true);
  expect(mentionsPrice("u$s80 por día")).toBe(true);
  expect(mentionsPrice("120.000 pesos")).toBe(true);
  expect(mentionsPrice("Abrimos a las 9 y cerramos a las 20")).toBe(false);
  expect(mentionsPrice(null)).toBe(false);
});

it("rentalCountsAsConfirmed", () => {
  expect(rentalCountsAsConfirmed({ status: "reserved", bookingConfirmed: true })).toBe(true);
  expect(rentalCountsAsConfirmed({ status: "reserved", bookingConfirmed: false })).toBe(false);
  expect(rentalCountsAsConfirmed({ status: "active", bookingConfirmed: false })).toBe(true);
  expect(rentalCountsAsConfirmed({ status: "cancelled", bookingConfirmed: true })).toBe(false);
});

describe("alertas", () => {
  it("Transferido se apaga con la primera respuesta posterior", () => {
    const transferredAt = d("2026-12-10T10:00:00Z");
    expect(transferActive({ transferredAt, lastOutboundAt: d("2026-12-10T09:59:00Z") })).toBe(true);
    expect(transferActive({ transferredAt, lastOutboundAt: d("2026-12-10T10:05:00Z") })).toBe(false);
    expect(transferActive({ transferredAt: null, lastOutboundAt: null })).toBe(false);
  });

  it("el seguimiento del bot se resuelve cuando el cliente escribe; el del equipo no", () => {
    const base = { followUpAt: d("2026-12-10T10:00:00Z"), lastInboundAt: d("2026-12-10T11:00:00Z"), status: "quoted" as const };
    expect(followUpActive({ ...base, followUpByTeam: false })).toBe(false);
    expect(followUpActive({ ...base, followUpByTeam: true })).toBe(true);
    expect(followUpActive({ ...base, followUpByTeam: true, status: "confirmed" })).toBe(false);
  });
});

describe("urgency", () => {
  const now = d("2026-12-10T12:00:00Z");
  const base = { urgentAt: null, urgentDismissedAt: null, alertAt: null, category: null, status: "to_confirm" as const };
  const ctx = { now, pickupAt: null, urgentHours: 12, owesReply: false };

  it("retiro dentro de las horas configuradas", () => {
    expect(urgency(base, { ...ctx, pickupAt: d("2026-12-10T20:00:00Z") })).toBe("pickup");
    expect(urgency(base, { ...ctx, pickupAt: d("2026-12-11T06:00:00Z") })).toBeNull();
    expect(urgency(base, { ...ctx, pickupAt: d("2026-12-10T20:00:00Z"), urgentHours: 0 })).toBeNull();
    expect(urgency({ ...base, status: "lost" }, { ...ctx, pickupAt: d("2026-12-10T20:00:00Z") })).toBeNull();
  });

  it("palabra sensible y reclamo sin contestar", () => {
    expect(urgency({ ...base, alertAt: now }, ctx)).toBe("alert_word");
    expect(urgency({ ...base, category: "claim" }, { ...ctx, owesReply: true })).toBe("claim");
    expect(urgency({ ...base, category: "claim" }, ctx)).toBeNull();
  });

  it("a mano manda; apagarla silencia lo calculado por 24 h", () => {
    expect(urgency({ ...base, urgentAt: now }, ctx)).toBe("manual");
    const dismissed = { ...base, alertAt: now, urgentDismissedAt: d("2026-12-10T08:00:00Z") };
    expect(urgency(dismissed, ctx)).toBeNull();
    expect(urgency(dismissed, { ...ctx, now: d("2026-12-11T09:00:00Z") })).toBe("alert_word");
  });
});

it("triageRank: transferidos, no leídos, A confirmar, seguimiento, cotizados, resto", () => {
  const none = { transfer: false, followUp: false, urgent: null };
  expect(triageRank({ alerts: { ...none, transfer: true }, unread: true, status: "new" })).toBe(0);
  expect(triageRank({ alerts: none, unread: true, status: "new" })).toBe(1);
  expect(triageRank({ alerts: none, unread: false, status: "to_confirm" })).toBe(2);
  expect(triageRank({ alerts: { ...none, followUp: true }, unread: false, status: "new" })).toBe(3);
  expect(triageRank({ alerts: none, unread: false, status: "quoted" })).toBe(4);
  expect(triageRank({ alerts: none, unread: false, status: "confirmed" })).toBe(5);
});

describe("autoStatusFromFacts (volver a automático)", () => {
  const on = { ruleQuoted: true, ruleToConfirm: true, ruleConfirmed: true };
  const none = { rentalConfirmed: false, inquiryLost: false, toConfirm: false, priceSent: false };

  it("sin nada pasa a Nuevo, aunque a mano estuviera en Perdido", () => {
    expect(autoStatusFromFacts(none, on)).toBe("new");
  });

  it("precio → Cotizado; link o comprobante → A confirmar; reserva confirmada → Confirmado", () => {
    expect(autoStatusFromFacts({ ...none, priceSent: true }, on)).toBe("quoted");
    expect(autoStatusFromFacts({ ...none, priceSent: true, toConfirm: true }, on)).toBe("to_confirm");
    expect(autoStatusFromFacts({ ...none, toConfirm: true, rentalConfirmed: true, inquiryLost: true }, on)).toBe("confirmed");
  });

  it("la consulta marcada perdida pesa más que lo cotizado", () => {
    expect(autoStatusFromFacts({ ...none, priceSent: true, inquiryLost: true }, on)).toBe("lost");
  });

  it("una regla apagada no cuenta", () => {
    expect(autoStatusFromFacts({ ...none, priceSent: true }, { ...on, ruleQuoted: false })).toBe("new");
  });
});
