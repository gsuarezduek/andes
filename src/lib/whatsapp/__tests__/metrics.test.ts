import { describe, it, expect } from "vitest";
import {
  buildWhatsAppMetrics,
  daysBetween,
  firstResponses,
  lastDays,
  type MetricsInput,
  type MetricsMessage,
} from "@/lib/whatsapp/metrics";

const d = (s: string) => new Date(s);
const hours = { slaMinutes: 120, businessOpenHour: 9, businessCloseHour: 20 };
// Mendoza = UTC-3: 13:00Z son las 10:00.
const msg = (conversationId: string, direction: "in" | "out", at: string, sentByBot = false): MetricsMessage => ({
  conversationId,
  direction,
  createdAt: d(at),
  sentByBot,
});
const start = d("2026-12-01T03:00:00Z");
const end = d("2026-12-03T03:00:00Z");

describe("firstResponses", () => {
  it("mide desde el primer mensaje del cliente; aparte, quién contestó primero y la respuesta de una persona", () => {
    const [contact] = firstResponses(
      [
        msg("a", "in", "2026-12-01T13:00:00Z"),
        msg("a", "in", "2026-12-01T13:05:00Z"),
        msg("a", "out", "2026-12-01T13:10:00Z", true),
        msg("a", "out", "2026-12-01T14:00:00Z"),
      ],
      start,
      end,
      hours,
    );
    expect(contact).toMatchObject({ minutes: 10, firstByBot: true, personMinutes: 60, lastInboundAt: d("2026-12-01T13:05:00Z") });
  });

  it("no cuenta la noche", () => {
    const [contact] = firstResponses(
      [msg("a", "in", "2026-12-01T22:30:00Z"), msg("a", "out", "2026-12-02T12:30:00Z")], // 19:30 → 9:30
      start,
      end,
      hours,
    );
    expect(contact.minutes).toBe(60);
  });

  it("seguir una charla no es un contacto nuevo; volver después de 24 h sí", () => {
    const contacts = firstResponses(
      [
        msg("a", "out", "2026-11-30T20:00:00Z"),
        msg("a", "in", "2026-12-01T13:00:00Z"), // sigue la charla de ayer
        msg("a", "in", "2026-12-02T14:00:00Z"),
      ],
      start,
      end,
      hours,
    );
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ at: d("2026-12-02T14:00:00Z"), minutes: null });
  });

  it("los contactos que empiezan después del período no cuentan", () => {
    expect(firstResponses([msg("a", "in", "2026-12-03T13:00:00Z")], start, end, hours)).toEqual([]);
  });
});

it("lastDays termina hoy en hora de Mendoza", () => {
  expect(lastDays(3, d("2026-12-04T01:00:00Z"))).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
});

it("daysBetween arma los días de Mendoza del período", () => {
  expect(daysBetween(start, end)).toEqual(["2026-12-01", "2026-12-02"]);
  // "Este mes" termina ahora: el día en curso entra.
  expect(daysBetween(start, d("2026-12-02T15:00:00Z"))).toEqual(["2026-12-01", "2026-12-02"]);
});

describe("buildWhatsAppMetrics", () => {
  const input: MetricsInput = {
    start,
    end,
    days: ["2026-12-01", "2026-12-02"],
    months: ["2026-10", "2026-11", "2026-12"],
    hours,
    trackedSince: d("2026-11-04T03:00:00Z"),
    messages: [
      msg("ig", "in", "2026-12-01T13:00:00Z"),
      msg("ig", "in", "2026-12-01T13:01:00Z"),
      msg("ig", "out", "2026-12-01T13:30:00Z", true),
      msg("ig", "out", "2026-12-01T15:00:00Z"),
      msg("dir", "in", "2026-12-02T13:00:00Z"),
      msg("cv", "in", "2026-12-02T14:00:00Z"),
      msg("read", "in", "2026-12-02T15:00:00Z"),
      msg("dir", "in", "2026-11-10T13:00:00Z"),
      msg("dir", "in", "2026-10-10T13:00:00Z"),
    ],
    conversations: [
      { id: "ig", source: "instagram", category: "new_booking", handledAt: null },
      { id: "dir", source: null, category: "new_booking", handledAt: null },
      { id: "cv", source: null, category: "job", handledAt: null },
      { id: "read", source: null, category: "booking_change", handledAt: d("2026-12-02T16:00:00Z") },
    ],
    inquiries: [
      { conversationId: "ig", openedAt: d("2026-12-01T13:00:00Z"), wonAt: d("2026-12-02T13:00:00Z"), lostAt: null, lostReason: null },
      { conversationId: "dir", openedAt: d("2026-12-02T13:00:00Z"), wonAt: null, lostAt: d("2026-12-02T15:00:00Z"), lostReason: "price" },
      { conversationId: "cv", openedAt: d("2026-12-02T14:00:00Z"), wonAt: null, lostAt: null, lostReason: null },
      { conversationId: "dir", openedAt: d("2026-11-10T13:00:00Z"), wonAt: d("2026-11-12T13:00:00Z"), lostAt: null, lostReason: null },
    ],
  };

  it("totales: chats sin postulaciones, sin responder sin lo marcado leído, bot y persona por separado", () => {
    const m = buildWhatsAppMetrics(input, null);
    expect(m.chatsByDay).toEqual([
      { day: "2026-12-01", count: 1 },
      { day: "2026-12-02", count: 2 },
    ]);
    expect(m.total).toMatchObject({
      chats: 3,
      contacts: 3,
      unanswered: 1,
      inquiries: 2,
      won: 1,
      lost: 1,
      open: 0,
      wonPercent: 50,
    });
    expect(m.total.firstResponse).toEqual({ count: 1, median: 30, average: 30 });
    expect(m.total.botResponse).toEqual({ count: 1, median: 30, average: 30 });
    expect(m.total.personResponse).toEqual({ count: 1, median: 120, average: 120 });
    expect(m.lostReasons).toEqual([{ label: "Precio", count: 1 }]);
    expect(m.bySource.map((s) => [s.value, s.wonPercent])).toEqual([
      ["instagram", 100],
      ["direct", 0],
    ]);
  });

  it("por mes: antes de las etiquetas de la IA no hay consultas ni conversión (no es 0%)", () => {
    const m = buildWhatsAppMetrics(input, null);
    expect(m.byMonth).toEqual([
      { month: "2026-10", chats: 1, inquiries: null, won: null, wonPercent: null },
      { month: "2026-11", chats: 1, inquiries: 1, won: 1, wonPercent: 100 },
      { month: "2026-12", chats: 3, inquiries: 2, won: 1, wonPercent: 50 },
    ]);
    expect(m.partiallyTracked).toBe(false);
  });

  it("el filtro de canal alcanza a todo", () => {
    const m = buildWhatsAppMetrics(input, "instagram");
    expect(m.total).toMatchObject({ chats: 1, inquiries: 1, wonPercent: 100 });
    expect(m.chatsByDay[1].count).toBe(0);
    expect(m.lostReasons).toEqual([]);
  });

  it("sin consultas no inventa un porcentaje", () => {
    expect(buildWhatsAppMetrics({ ...input, inquiries: [] }, null).total.wonPercent).toBeNull();
  });

  it("un período que empieza antes de las etiquetas lo avisa", () => {
    expect(buildWhatsAppMetrics({ ...input, start: d("2026-10-01T03:00:00Z") }, null).partiallyTracked).toBe(true);
  });
});
