import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    whatsAppInquiry: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    rental: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { closeWonInquiries, saveInquiry } from "@/lib/whatsapp/inquiries";
import { cleanInquiry } from "@/lib/whatsapp/classification-parse";
import { isInquiryDue } from "@/lib/whatsapp/triage";

const d = (s: string) => new Date(s);

describe("closeWonInquiries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.whatsAppInquiry.updateMany.mockResolvedValue({ count: 1 });
  });
  const inquiry = (rentalId: string | null = null) =>
    prismaMock.whatsAppInquiry.findMany.mockResolvedValue([
      { id: "i1", openedAt: d("2026-12-02T12:00:00Z"), conversation: { phoneE164: "+5492611234567", rentalId } },
    ]);

  it("se cierra con una reserva posterior del mismo teléfono", async () => {
    inquiry();
    prismaMock.rental.findMany.mockResolvedValue([
      { id: "otro", createdAt: d("2026-12-03T12:00:00Z"), clientPhone: "2617654321" },
      { id: "r1", createdAt: d("2026-12-03T13:00:00Z"), clientPhone: "0261 15 123-4567" },
    ]);
    expect(await closeWonInquiries()).toBe(1);
    expect(prismaMock.whatsAppInquiry.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { wonAt: d("2026-12-03T13:00:00Z"), rentalId: "r1" } }),
    );
  });

  it("se cierra con la reserva vinculada aunque tenga otro teléfono", async () => {
    inquiry("r1");
    prismaMock.rental.findMany.mockResolvedValue([{ id: "r1", createdAt: d("2026-12-03T13:00:00Z"), clientPhone: null }]);
    expect(await closeWonInquiries("c1")).toBe(1);
  });

  it("una reserva anterior a la consulta no la cierra", async () => {
    inquiry("r1");
    prismaMock.rental.findMany.mockResolvedValue([
      { id: "r1", createdAt: d("2026-12-01T13:00:00Z"), clientPhone: "+5492611234567" },
    ]);
    expect(await closeWonInquiries()).toBe(0);
  });
});

it("lo corregido a mano no lo pisa la IA: solo completa lo vacío", async () => {
  const row = { ...cleanInquiry({ passengers: 4, pickupPlace: "Hotel" }), id: "i1", editedAt: d("2026-12-02T12:00:00Z") };
  prismaMock.whatsAppInquiry.findFirst.mockResolvedValue(row);
  await saveInquiry("c1", cleanInquiry({ passengers: 2, pickupPlace: "Aeropuerto", pickupTime: "10:00" }), { openIfMissing: true });
  expect(prismaMock.whatsAppInquiry.update.mock.calls[0][0].data).toMatchObject({
    passengers: 4,
    pickupPlace: "Hotel",
    pickupTime: "10:00",
  });
});

describe("isInquiryDue", () => {
  const now = d("2026-12-04T12:00:00Z");
  const base = { openedAt: d("2026-12-01T12:00:00Z"), lastMessageAt: d("2026-12-02T12:00:00Z"), confirmedAt: null, archivedAt: null };

  it("pasadas las horas sin reserva ni mensajes", () => {
    expect(isInquiryDue(base, 24, now)).toBe(true);
    expect(isInquiryDue(base, 72, now)).toBe(false);
  });

  it("un seguimiento reinicia la cuenta; confirmada, archivada o sin consulta no avisa", () => {
    expect(isInquiryDue({ ...base, lastMessageAt: d("2026-12-04T09:00:00Z") }, 24, now)).toBe(false);
    expect(isInquiryDue({ ...base, confirmedAt: now }, 24, now)).toBe(false);
    expect(isInquiryDue({ ...base, archivedAt: now }, 24, now)).toBe(false);
    expect(isInquiryDue({ ...base, openedAt: null }, 24, now)).toBe(false);
  });
});
