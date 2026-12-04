import { describe, it, expect } from "vitest";
import { buildWhatsAppMetrics, firstResponses, lastDays, type MetricsMessage } from "@/lib/whatsapp/metrics";

const d = (s: string) => new Date(s);
const hours = { slaMinutes: 120, businessOpenHour: 9, businessCloseHour: 20 };
// Mendoza = UTC-3: 13:00Z son las 10:00.
const msg = (conversationId: string, direction: "in" | "out", at: string, sentByBot = false): MetricsMessage => ({
  conversationId,
  direction,
  createdAt: d(at),
  sentByBot,
});
const from = d("2026-12-01T03:00:00Z");

describe("firstResponses", () => {
  it("mide desde el primer mensaje del cliente, y aparte la respuesta de una persona", () => {
    const [contact] = firstResponses(
      [
        msg("a", "in", "2026-12-01T13:00:00Z"),
        msg("a", "in", "2026-12-01T13:05:00Z"),
        msg("a", "out", "2026-12-01T13:10:00Z", true),
        msg("a", "out", "2026-12-01T14:00:00Z"),
      ],
      from,
      hours,
    );
    expect(contact).toMatchObject({ minutes: 10, personMinutes: 60 });
  });

  it("no cuenta la noche", () => {
    const [contact] = firstResponses(
      [msg("a", "in", "2026-12-01T22:30:00Z"), msg("a", "out", "2026-12-02T12:30:00Z")], // 19:30 → 9:30
      from,
      hours,
    );
    expect(contact.minutes).toBe(60);
  });

  it("seguir una charla no es un contacto nuevo; volver después de 24 h sí", () => {
    const contacts = firstResponses(
      [
        msg("a", "out", "2026-11-30T20:00:00Z"),
        msg("a", "in", "2026-12-01T13:00:00Z"), // sigue la charla de ayer
        msg("a", "in", "2026-12-03T13:00:00Z"),
      ],
      from,
      hours,
    );
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ at: d("2026-12-03T13:00:00Z"), minutes: null });
  });
});

it("lastDays termina hoy en hora de Mendoza", () => {
  expect(lastDays(3, d("2026-12-04T01:00:00Z"))).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
});

describe("buildWhatsAppMetrics", () => {
  const input = {
    days: ["2026-12-01", "2026-12-02"],
    from,
    hours,
    messages: [
      msg("ig", "in", "2026-12-01T13:00:00Z"),
      msg("ig", "in", "2026-12-01T13:01:00Z"),
      msg("ig", "out", "2026-12-01T13:30:00Z"),
      msg("dir", "in", "2026-12-02T13:00:00Z"),
      msg("cv", "in", "2026-12-02T14:00:00Z"),
    ],
    conversations: [
      { id: "ig", source: "instagram" as const, category: "inquiry" as const },
      { id: "dir", source: null, category: "inquiry" as const },
      { id: "cv", source: null, category: "job" as const },
    ],
    inquiries: [
      { conversationId: "ig", wonAt: d("2026-12-02T13:00:00Z"), lostAt: null, lostReason: null },
      { conversationId: "dir", wonAt: null, lostAt: d("2026-12-02T15:00:00Z"), lostReason: "price" as const },
    ],
  };

  it("totales: un chat cuenta una vez por día y un CV no espera respuesta", () => {
    const m = buildWhatsAppMetrics(input, null);
    expect(m.chatsByDay).toEqual([
      { day: "2026-12-01", count: 1 },
      { day: "2026-12-02", count: 2 },
    ]);
    expect(m.total).toMatchObject({ chats: 3, contacts: 2, unanswered: 1, firstResponse: 30, inquiries: 2, won: 1, lost: 1, wonPercent: 50 });
    expect(m.lostReasons).toEqual([{ label: "Precio", count: 1 }]);
    expect(m.bySource.map((s) => [s.value, s.wonPercent])).toEqual([
      ["instagram", 100],
      ["direct", 0],
    ]);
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
});
