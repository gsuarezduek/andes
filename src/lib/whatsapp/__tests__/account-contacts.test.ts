import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    paymentMethod: { findMany: vi.fn() },
    whatsAppConversation: { findMany: vi.fn(), updateMany: vi.fn() },
    whatsAppInquiry: { deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { accountContactIndex, linkAccountContact, linkAccountContacts, matchAccountContact } from "@/lib/whatsapp/account-contacts";

const account = (over: Record<string, unknown>) => ({
  id: "a1",
  name: "Juan",
  ownership: "associate",
  whatsappPhone: "+54 9 261 555-1234",
  parent: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.whatsAppConversation.updateMany.mockResolvedValue({ count: 1 });
});

describe("cruce de teléfonos de Caja con chats (v241)", () => {
  it("reconoce el número tipeado de cualquier forma; asociado = Equipo, proveedor = Proveedor", async () => {
    prismaMock.paymentMethod.findMany.mockResolvedValue([
      account({}),
      account({ id: "p1", name: "Gomería", ownership: "provider", whatsappPhone: "0261 15 444-9999" }),
      account({ id: "x", whatsappPhone: "-" }),
    ]);
    const index = await accountContactIndex();
    expect(index.size).toBe(2);
    expect(matchAccountContact("+5492615551234", index)).toMatchObject({ category: "team", href: "/caja/asociados/a1" });
    expect(matchAccountContact("+5492614449999", index)).toMatchObject({ category: "vendor", href: "/caja/proveedores/p1" });
    expect(matchAccountContact("+5492610000000", index)).toBeNull();
  });

  it("una subcuenta lleva a la cuenta principal", async () => {
    prismaMock.paymentMethod.findMany.mockResolvedValue([
      account({ id: "sub", name: "Juan efectivo", parent: { id: "a1", name: "Juan" } }),
    ]);
    const index = await accountContactIndex();
    expect(matchAccountContact("+5492615551234", index)).toMatchObject({ id: "a1", name: "Juan" });
  });

  it("no pisa un tema elegido a mano; si no, lo pasa a Equipo y apaga las alertas", async () => {
    prismaMock.paymentMethod.findMany.mockResolvedValue([account({})]);
    const chat = { id: "c1", phoneE164: "+5492615551234", category: "new_booking" as const, categoryManual: true };
    expect(await linkAccountContact(chat)).toBe(chat);
    expect(prismaMock.whatsAppConversation.updateMany).not.toHaveBeenCalled();

    const linked = await linkAccountContact({ ...chat, categoryManual: false });
    expect(linked).toMatchObject({ category: "team", categoryManual: true });
    const writes = prismaMock.whatsAppConversation.updateMany.mock.calls.map((c) => c[0].data);
    expect(writes[0]).toEqual({ category: "team", categoryManual: true });
    expect(writes[1]).toMatchObject({ followUpAt: null, urgentAt: null, transferredAt: null });
  });

  it("el barrido del cron solo toca chats sin tema a mano y agrupa por tema", async () => {
    prismaMock.paymentMethod.findMany.mockResolvedValue([
      account({}),
      account({ id: "p1", ownership: "provider", whatsappPhone: "2614449999" }),
    ]);
    prismaMock.whatsAppConversation.findMany.mockResolvedValue([
      { id: "c1", phoneE164: "+5492615551234" },
      { id: "c2", phoneE164: "+5492614449999" },
      { id: "c3", phoneE164: "+5492610000000" },
    ]);
    expect(await linkAccountContacts()).toBe(2);
    expect(prismaMock.whatsAppConversation.findMany.mock.calls[0][0].where).toEqual({ categoryManual: false });
    const categories = prismaMock.whatsAppConversation.updateMany.mock.calls
      .map((c) => c[0])
      .filter((c) => "category" in c.data)
      .map((c) => [c.where.id.in, c.data.category]);
    expect(categories).toEqual([
      [["c1"], "team"],
      [["c2"], "vendor"],
    ]);
  });
});
