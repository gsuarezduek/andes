import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    roomCalendarFeed: { findUnique: vi.fn(), update: vi.fn() },
    roomBooking: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { syncRoomFeed } from "../sync";

const ICAL = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:evt-1@booking.com",
  "DTSTART;VALUE=DATE:20261210",
  "DTEND;VALUE=DATE:20261213",
  "SUMMARY:CLOSED - Not available",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "b-1",
    feedId: "feed-1",
    externalUid: "evt-1@booking.com",
    startDate: new Date("2026-12-10T00:00:00Z"),
    endDate: new Date("2026-12-13T00:00:00Z"),
    externalLabel: "CLOSED - Not available",
    externalDescription: null,
    isBlock: false,
    status: "confirmed",
    cancelledAt: null,
    cancelledManuallyAt: null,
    datesEditedAt: null,
    ...overrides,
  };
}

describe("syncRoomFeed — cancelación a mano (v182)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T15:00:00Z"));
    prismaMock.roomCalendarFeed.findUnique.mockResolvedValue({ id: "feed-1", roomId: "room-1", source: "booking", url: "https://x" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: async () => ICAL }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("no vuelve a confirmar una estadía cancelada a mano aunque el evento siga en el feed", async () => {
    const cancelledAt = new Date("2026-12-11T10:00:00Z");
    prismaMock.roomBooking.findMany.mockResolvedValue([
      booking({ status: "cancelled", cancelledAt, cancelledManuallyAt: cancelledAt }),
    ]);
    const r = await syncRoomFeed("feed-1");
    expect(r.ok).toBe(true);
    expect(r.updated).toBe(0);
    expect(prismaMock.roomBooking.update).not.toHaveBeenCalled();
  });

  it("si el feed cambia otro dato, la actualiza pero la deja cancelada", async () => {
    const cancelledAt = new Date("2026-12-11T10:00:00Z");
    prismaMock.roomBooking.findMany.mockResolvedValue([
      booking({ status: "cancelled", cancelledAt, cancelledManuallyAt: cancelledAt, externalLabel: "viejo" }),
    ]);
    await syncRoomFeed("feed-1");
    expect(prismaMock.roomBooking.update).toHaveBeenCalledTimes(1);
    const data = prismaMock.roomBooking.update.mock.calls[0]![0].data;
    expect(data.status).toBe("cancelled");
    expect(data.cancelledAt).toBe(cancelledAt);
  });

  it("una cancelada sin marca manual que vuelve al feed se confirma (comportamiento de siempre)", async () => {
    prismaMock.roomBooking.findMany.mockResolvedValue([booking({ status: "cancelled", cancelledAt: new Date() })]);
    await syncRoomFeed("feed-1");
    expect(prismaMock.roomBooking.update.mock.calls[0]![0].data.status).toBe("confirmed");
  });
});
