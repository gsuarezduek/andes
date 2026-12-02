import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, sendMock, putMock } = vi.hoisted(() => ({
  prismaMock: {
    roomCheckIn: { findUnique: vi.fn(), update: vi.fn() },
    roomContractVersion: { findUnique: vi.fn(), findFirst: vi.fn() },
  },
  sendMock: vi.fn(),
  putMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/storage", () => ({
  storage: () => ({ get: vi.fn().mockRejectedValue(new Error("no file")), put: putMock }),
  roomCheckInPdfKey: (id: string) => `actas/rooms/${id}.pdf`,
}));
vi.mock("@/lib/email/settings", () => ({
  resolveEmailConfig: vi.fn().mockResolvedValue({
    from: "andes@example.com",
    content: { greeting: "Hola", attachmentNote: "Adjunto", regards: "Saludos" },
  }),
}));
vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({ emails: { send: sendMock } })),
}));

import { renderRoomCheckInPdf, generateAndSendRoomCheckIn } from "../check-in-server";

function checkIn(overrides: Record<string, unknown> = {}) {
  return {
    id: "ci-1",
    language: "es",
    guestName: "Ana Gómez",
    guestDocNumber: "30111222",
    guestNationality: "Argentina",
    guestAddress: null,
    guestCountry: null,
    guestPhone: "+54 261 555",
    guestEmail: "ana@example.com",
    emergencyContact: null,
    cardBrand: "Visa",
    cardLast4: "3704",
    documentKeys: [],
    inventory: [
      { label: "Toallas y toallones", ok: true },
      { label: "Ventilador", ok: false },
    ],
    inventoryNotes: "Falta el control del ventilador",
    roomName: "Habitación 1",
    roomAddress: "Calle 123",
    startDate: new Date("2026-12-05T00:00:00Z"),
    endDate: new Date("2026-12-08T00:00:00Z"),
    checkInTime: "14:00",
    checkOutTime: "10:00",
    currency: "ars",
    totalAmount: 300000,
    paidAmount: 100000,
    guaranteeAmount: 50000,
    guaranteeCurrency: "ars",
    guaranteeMethodName: "Efectivo",
    contractVersionId: null,
    signatureKey: "uploads/d/signature.png",
    signerName: "Ana Gómez",
    userName: "Empleado",
    createdAt: new Date("2026-12-05T17:00:00Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_API_KEY = "re_test";
  process.env.ADMIN_EMAIL = "admin@example.com";
  sendMock.mockResolvedValue({ data: { id: "x" }, error: null });
});

describe("renderRoomCheckInPdf", () => {
  it("renderiza un PDF en español y en inglés (sin firma disponible no explota)", async () => {
    prismaMock.roomCheckIn.findUnique.mockResolvedValue(checkIn());
    const es = await renderRoomCheckInPdf("ci-1");
    expect(es.subarray(0, 4).toString()).toBe("%PDF");
    prismaMock.roomCheckIn.findUnique.mockResolvedValue(checkIn({ language: "en" }));
    const en = await renderRoomCheckInPdf("ci-1");
    expect(en.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("generateAndSendRoomCheckIn", () => {
  it("guarda el PDF y manda un mail al huésped y otro al admin", async () => {
    prismaMock.roomCheckIn.findUnique.mockResolvedValue(checkIn());
    prismaMock.roomCheckIn.update.mockResolvedValue(checkIn());
    await generateAndSendRoomCheckIn("ci-1");
    expect(putMock).toHaveBeenCalledWith("actas/rooms/ci-1.pdf", expect.any(Buffer), "application/pdf");
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(sendMock.mock.calls.map((c) => c[0].to[0])).toEqual(["ana@example.com", "admin@example.com"]);
    const last = prismaMock.roomCheckIn.update.mock.calls.at(-1)![0].data;
    expect(last.clientEmailStatus).toBe("sent");
    expect(last.adminEmailStatus).toBe("sent");
  });

  it("sin mail del huésped lo omite pero igual manda la copia al admin", async () => {
    prismaMock.roomCheckIn.findUnique.mockResolvedValue(checkIn({ guestEmail: null }));
    prismaMock.roomCheckIn.update.mockResolvedValue(checkIn({ guestEmail: null }));
    await generateAndSendRoomCheckIn("ci-1");
    expect(sendMock).toHaveBeenCalledTimes(1);
    const last = prismaMock.roomCheckIn.update.mock.calls.at(-1)![0].data;
    expect(last.clientEmailStatus).toBe("skipped");
    expect(last.adminEmailStatus).toBe("sent");
  });
});
