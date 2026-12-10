import { describe, it, expect } from "vitest";
import { businessMinutesBetween, findAlertTerm, formatMinutes, priorityRank, rentalToday, slaStatus } from "@/lib/whatsapp/triage";

const d = (s: string) => new Date(s);
const WORDS = ["defensa del consumidor", "abogado", "retención", "daños", "reclamo"];

describe("findAlertTerm", () => {
  it("encuentra la palabra sin importar mayúsculas, tildes ni plural", () => {
    expect(findAlertTerm("Voy a DEFENSA DEL  CONSUMIDOR", WORDS)).toBe("defensa del consumidor");
    expect(findAlertTerm("me hicieron una retencion de más", WORDS)).toBe("retención");
    expect(findAlertTerm("tiene un daño en la puerta", WORDS)).toBe("daños");
    expect(findAlertTerm("varios reclamos", WORDS)).toBe("reclamo");
  });

  it("no confunde 'danos' con 'daños' ni busca en medio de otra palabra", () => {
    expect(findAlertTerm("danos el precio por favor", WORDS)).toBeNull();
    expect(findAlertTerm("subreclamo", WORDS)).toBeNull();
    expect(findAlertTerm(null, WORDS)).toBeNull();
    expect(findAlertTerm("hola", ["", "  "])).toBeNull();
  });
});

describe("businessMinutesBetween (Mendoza, UTC-3)", () => {
  it("dentro del horario cuenta todo", () => {
    expect(businessMinutesBetween(d("2026-12-01T13:00:00Z"), d("2026-12-01T15:30:00Z"), 9, 20)).toBe(150);
  });

  it("de noche no corre: escribió 23:00, son las 10:00 del día siguiente", () => {
    expect(businessMinutesBetween(d("2026-12-02T02:00:00Z"), d("2026-12-02T13:00:00Z"), 9, 20)).toBe(60);
  });

  it("suma los días del medio enteros", () => {
    // 19:00 del 1 a 10:00 del 3: 1 h + 11 h + 1 h
    expect(businessMinutesBetween(d("2026-12-01T22:00:00Z"), d("2026-12-03T13:00:00Z"), 9, 20)).toBe(13 * 60);
  });

  it("acepta cierre a las 24 y rangos vacíos", () => {
    expect(businessMinutesBetween(d("2026-12-02T01:00:00Z"), d("2026-12-02T04:00:00Z"), 0, 24)).toBe(180);
    expect(businessMinutesBetween(d("2026-12-02T01:00:00Z"), d("2026-12-01T01:00:00Z"), 9, 20)).toBe(0);
  });
});

describe("slaStatus", () => {
  const config = { slaMinutes: 120, businessOpenHour: 9, businessCloseHour: 20 };
  const now = d("2026-12-01T18:00:00Z");
  const chat = (awaitingSince: string | null, courtesyOnly = false, category: "new_booking" | "vendor" | null = null) => ({
    awaitingSince: awaitingSince ? d(awaitingSince) : null,
    category,
    courtesyOnly,
    archivedAt: null,
  });

  it("rojo recién pasado el límite", () => {
    expect(slaStatus(chat("2026-12-01T16:00:00Z"), config, now)).toEqual({ minutes: 120, level: "warn" });
    expect(slaStatus(chat("2026-12-01T15:59:00Z"), config, now)?.level).toBe("late");
    expect(slaStatus(chat("2026-12-01T17:30:00Z"), config, now)?.level).toBe("ok");
  });

  it("no cuenta lo contestado, la cortesía, los proveedores ni lo de hace más de una semana", () => {
    expect(slaStatus(chat(null), config, now)).toBeNull();
    expect(slaStatus(chat("2026-12-01T10:00:00Z", true), config, now)).toBeNull();
    expect(slaStatus(chat("2026-12-01T10:00:00Z", false, "vendor"), config, now)).toBeNull();
    expect(slaStatus(chat("2026-11-20T10:00:00Z"), config, now)).toBeNull();
  });
});

describe("priorityRank", () => {
  const now = d("2026-12-04T12:00:00Z");
  const none = { transfer: false, followUp: false, urgent: null };
  const base = { alerts: none, awaitingSince: now, unread: true, inquiryStart: null };

  it("urgentes primero, retiros próximos después", () => {
    expect(priorityRank({ ...base, alerts: { ...none, urgent: "claim" } }, now)).toBe(0);
    expect(priorityRank({ ...base, alerts: { ...none, urgent: "alert_word" } }, now)).toBe(0);
    expect(priorityRank({ ...base, alerts: { ...none, urgent: "pickup" } }, now)).toBe(0);
    expect(priorityRank({ ...base, inquiryStart: d("2026-12-04T00:00:00Z") }, now)).toBe(1);
    expect(priorityRank({ ...base, inquiryStart: d("2027-02-01T00:00:00Z") }, now)).toBe(2);
    expect(priorityRank(base, now)).toBe(2);
  });

  it("un retiro próximo o una consulta ya contestados no quedan arriba", () => {
    const answered = { ...base, awaitingSince: null, unread: false };
    expect(priorityRank({ ...answered, alerts: { ...none, urgent: "pickup" } }, now)).toBe(2);
    expect(priorityRank({ ...answered, inquiryStart: d("2026-12-05T00:00:00Z") }, now)).toBe(2);
    // Un urgente marcado a mano queda arriba aunque esté contestado.
    expect(priorityRank({ ...answered, alerts: { ...none, urgent: "manual" } }, now)).toBe(0);
  });
});

it("formatMinutes", () => {
  expect([45, 120, 190].map(formatMinutes)).toEqual(["45 min", "2 h", "3 h 10 min"]);
});

describe("rentalToday", () => {
  const now = new Date("2026-12-04T15:00:00Z"); // 12:00 en Mendoza
  const rental = {
    status: "reserved",
    bookingConfirmed: true,
    startAt: new Date("2026-12-04T20:00:00Z"),
    endAt: new Date("2026-12-08T13:00:00Z"),
  };

  it("retiro de una reserva confirmada que sale hoy", () => {
    expect(rentalToday(rental, now)).toEqual({ kind: "pickup", at: rental.startAt });
    expect(rentalToday({ ...rental, bookingConfirmed: false }, now)).toBeNull();
    expect(rentalToday({ ...rental, startAt: new Date("2026-12-05T13:00:00Z") }, now)).toBeNull();
  });

  it("devolución de un alquiler en curso; el día es el de Mendoza, no el UTC", () => {
    const active = { ...rental, status: "active", startAt: new Date("2026-12-01T13:00:00Z") };
    expect(rentalToday({ ...active, endAt: new Date("2026-12-05T01:00:00Z") }, now)?.kind).toBe("return"); // 22:00 de hoy
    expect(rentalToday({ ...active, endAt: new Date("2026-12-05T04:00:00Z") }, now)).toBeNull();
  });
});
