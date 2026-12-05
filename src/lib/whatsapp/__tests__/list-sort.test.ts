import { describe, it, expect } from "vitest";
import { parseChatSort, sortConversations } from "@/lib/whatsapp/list-sort";
import type { ConversationState } from "@/lib/whatsapp/conversations";

type Row = {
  id: string;
  pinnedAt: Date | null;
  lastMessageAt: Date | null;
  rank: number;
  state: ConversationState;
  todayEvent: { at: Date } | null;
  openInquiry: { startDate: Date | null } | null;
};

const row = (id: string, last: string | null, extra: Partial<Row> = {}): Row => ({
  id,
  pinnedAt: null,
  lastMessageAt: last ? new Date(last) : null,
  rank: 2,
  state: "read",
  todayEvent: null,
  openInquiry: null,
  ...extra,
});

const ids = (rows: Row[]) => rows.map((r) => r.id);

describe("parseChatSort", () => {
  it("por defecto, último mensaje", () => {
    expect(parseChatSort(undefined)).toBe("recent");
    expect(parseChatSort("cualquiera")).toBe("recent");
    expect(parseChatSort("priority")).toBe("priority");
  });
});

describe("sortConversations", () => {
  const list = [
    row("viejo-reclamo", "2026-12-01T10:00:00Z", { rank: 0, state: "unread" }),
    row("reciente-leido", "2026-12-04T10:00:00Z"),
    row("medio-no-leido", "2026-12-03T10:00:00Z", { state: "unread" }),
    row("sin-mensajes", null),
  ];

  it("último mensaje: el más reciente arriba, sin importar la prioridad", () => {
    expect(ids(sortConversations(list, "recent"))).toEqual([
      "reciente-leido",
      "medio-no-leido",
      "viejo-reclamo",
      "sin-mensajes",
    ]);
  });

  it("prioridad: reclamos, después por estado y, en empate, el más reciente", () => {
    expect(ids(sortConversations(list, "priority"))).toEqual([
      "viejo-reclamo",
      "medio-no-leido",
      "reciente-leido",
      "sin-mensajes",
    ]);
  });

  it("las fijadas van primero en los dos órdenes", () => {
    const pinned = [...list, row("fijado", "2026-11-01T10:00:00Z", { pinnedAt: new Date("2026-11-02T00:00:00Z") })];
    expect(sortConversations(pinned, "recent")[0].id).toBe("fijado");
    expect(sortConversations(pinned, "priority")[0].id).toBe("fijado");
  });

  it("no modifica la lista original", () => {
    const copy = [...list];
    sortConversations(list, "recent");
    expect(list).toEqual(copy);
  });
});
