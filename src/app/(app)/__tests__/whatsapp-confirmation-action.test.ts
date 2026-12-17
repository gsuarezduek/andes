import { describe, it, expect, vi, beforeEach } from "vitest";
import { suggestedConfirmationLocale, getConfirmationDictionary } from "@/lib/booking-confirmation/dictionary";

const { prismaMock, requireUserMock, getChatRentalsMock, renderMock, sendMediaMock } = vi.hoisted(() => ({
  prismaMock: { whatsAppConversation: { findUnique: vi.fn() } },
  requireUserMock: vi.fn(),
  getChatRentalsMock: vi.fn(),
  renderMock: vi.fn(),
  sendMediaMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/whatsapp/chat-rentals", () => ({ getChatRentals: getChatRentalsMock }));
vi.mock("@/lib/booking-confirmation/server", () => ({ renderBookingConfirmation: renderMock }));
vi.mock("@/lib/whatsapp/send", () => ({
  sendMediaMessage: sendMediaMock,
  sendTextMessage: vi.fn(),
  reopenWithTemplate: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import { sendBookingConfirmation } from "@/app/(app)/whatsapp/actions";

const PDF = Buffer.from("%PDF-1.4 test");

beforeEach(() => {
  vi.clearAllMocks();
  requireUserMock.mockResolvedValue({ id: "u1", name: "Ana", email: "ana@x.com", role: "empleado" });
  prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: null, phoneE164: "+5511999990000" });
  getChatRentalsMock.mockResolvedValue([{ id: "r1", status: "reserved" }]);
  renderMock.mockResolvedValue({ pdf: PDF, fileName: "confirmacion-3427-pt.pdf", number: "3427" });
  sendMediaMock.mockResolvedValue(undefined);
});

describe("sendBookingConfirmation", () => {
  it("manda el PDF como documento por un link propio de 30 días, con el texto y el link en el idioma elegido", async () => {
    const before = Date.now();
    const res = await sendBookingConfirmation("c1", "r1", "pt");
    expect(res).toEqual({});
    expect(renderMock).toHaveBeenCalledWith("r1", "pt");
    expect(sendMediaMock).toHaveBeenCalledWith(
      "c1",
      { buffer: PDF, mimeType: "application/pdf", filename: "confirmacion-3427-pt.pdf" },
      undefined,
      "u1",
      expect.any(String),
      expect.objectContaining({ until: expect.any(Date), caption: expect.any(Function) }),
    );
    const publicLink = sendMediaMock.mock.calls[0][5] as { until: Date; caption: (url: string) => string };
    const days = (publicLink.until.getTime() - before) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThanOrEqual(29.99);
    expect(days).toBeLessThan(30.01);
    expect(publicLink.caption("https://andes.test/d/abc/confirmacion.pdf")).toBe(
      "Segue o comprovante da sua reserva N.º 3427. Obrigado por nos escolher!\n\n" +
        "Se não conseguir ver o arquivo, baixe aqui (disponível por 30 dias): https://andes.test/d/abc/confirmacion.pdf",
    );
  });

  it("nunca manda el comprobante de una reserva que no es de este chat", async () => {
    const res = await sendBookingConfirmation("c1", "otra-reserva", "es");
    expect(res.error).toBe("Esa reserva no es de este cliente.");
    expect(renderMock).not.toHaveBeenCalled();
    expect(sendMediaMock).not.toHaveBeenCalled();
  });

  it("no manda el de una reserva cancelada", async () => {
    getChatRentalsMock.mockResolvedValue([{ id: "r1", status: "cancelled" }]);
    const res = await sendBookingConfirmation("c1", "r1", "es");
    expect(res.error).toBe("La reserva está cancelada.");
    expect(sendMediaMock).not.toHaveBeenCalled();
  });

  it("rechaza un idioma inválido", async () => {
    const res = await sendBookingConfirmation("c1", "r1", "it");
    expect(res.error).toBe("Idioma inválido.");
    expect(sendMediaMock).not.toHaveBeenCalled();
  });

  it("devuelve el error del envío (por ejemplo, ventana de 24 h cerrada) en vez de tirar", async () => {
    sendMediaMock.mockRejectedValue(new Error("Pasaron más de 24hs desde el último mensaje del cliente"));
    const res = await sendBookingConfirmation("c1", "r1", "es");
    expect(res.error).toContain("24hs");
  });
});

describe("suggestedConfirmationLocale", () => {
  it("portugués para Brasil y Portugal; si no, el idioma de la reserva", () => {
    expect(suggestedConfirmationLocale("es", "+5511999990000")).toBe("pt");
    expect(suggestedConfirmationLocale("en", "+351912345678")).toBe("pt");
    expect(suggestedConfirmationLocale("es", "+5492612306787")).toBe("es");
    expect(suggestedConfirmationLocale("en", "+14155550100")).toBe("en");
    expect(suggestedConfirmationLocale("es", null)).toBe("es");
  });

  it("texto del mensaje en los tres idiomas", () => {
    expect(getConfirmationDictionary("es").whatsappCaption("3427")).toBe(
      "Te enviamos el comprobante de tu reserva N.º 3427. ¡Gracias por elegirnos!",
    );
    expect(getConfirmationDictionary("en").whatsappCaption("3427")).toBe(
      "Here is the confirmation of your booking No. 3427. Thank you for choosing us!",
    );
  });
});
