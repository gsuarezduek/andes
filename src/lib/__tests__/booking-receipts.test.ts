import { describe, it, expect } from "vitest";
import { parseBookingReceipts, toBookingReceipts } from "@/lib/booking-receipts";

describe("toBookingReceipts", () => {
  it("convierte el Unix real a ISO y descarta tipos no permitidos", () => {
    const out = toBookingReceipts([
      { id: 1, ts: 1800000000, mime: "application/pdf", locked: true },
      { id: 2, ts: 1800000100, mime: "text/html", locked: true },
      { id: 0, ts: 1800000200, mime: "image/png", locked: false },
    ]);
    expect(out).toEqual([{ id: 1, uploadedAt: "2027-01-15T08:00:00.000Z", mime: "application/pdf", locked: true }]);
  });
});

describe("parseBookingReceipts", () => {
  it("tolera null y basura", () => {
    expect(parseBookingReceipts(null)).toEqual([]);
    expect(parseBookingReceipts("x")).toEqual([]);
    expect(parseBookingReceipts([{ id: "1" }, null, { id: 3, uploadedAt: "no", mime: "image/png" }])).toEqual([]);
  });

  it("lee lo que guardó el sync", () => {
    const saved = [{ id: 4, uploadedAt: "2027-01-15T08:00:00.000Z", mime: "image/webp", locked: false }];
    expect(parseBookingReceipts(saved)).toEqual(saved);
  });
});
