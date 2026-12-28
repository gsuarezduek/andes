import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, requireAdminMock, unverifyMock, revalidateTagMock } = vi.hoisted(() => {
  const prismaMock = {
    rental: { findUnique: vi.fn(), update: vi.fn() },
    rentalPriceEdit: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  return { prismaMock, requireAdminMock: vi.fn(), unverifyMock: vi.fn(), revalidateTagMock: vi.fn() };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth-helpers", () => ({ requireAdmin: requireAdminMock }));
vi.mock("@/lib/rental-verification-server", () => ({ autoUnverifyRental: unverifyMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: revalidateTagMock }));

import { correctRentalTotal } from "@/app/(app)/rentals/actions/correct-total";

const finished = (pricing: object | null, status = "finished") => ({ status, pricing });
const input = { total: "400.000", expectedTotal: 650000, reason: "El precio acordado era otro" };

beforeEach(() => {
  vi.clearAllMocks();
  requireAdminMock.mockResolvedValue({ id: "adm1", name: "Admin", role: "admin" });
  prismaMock.$transaction.mockImplementation((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock));
});

describe("correctRentalTotal (v295)", () => {
  it("corrige total y saldo, deja historial, desverifica y refresca Reportes", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(finished({ total: 650000, paid: 400000, balance: 250000 }));
    expect(await correctRentalTotal("r1", input)).toEqual({});
    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { pricing: { total: 400000, paid: 400000, balance: 0 } },
    });
    expect(prismaMock.rentalPriceEdit.create.mock.calls[0][0].data).toMatchObject({
      previousTotal: 650000,
      newTotal: 400000,
      afterReturn: true,
      summary: "Corrección del total: El precio acordado era otro",
      createdByName: "Admin",
    });
    expect(unverifyMock).toHaveBeenCalledOnce();
    expect(revalidateTagMock).toHaveBeenCalledWith("reports", "max");
  });

  it("sin permiso de admin no hace nada", async () => {
    requireAdminMock.mockRejectedValue(new Error("forbidden"));
    await expect(correctRentalTotal("r1", input)).rejects.toThrow();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["no finalizada", finished({ total: 650000 }, "active"), input],
    ["sin total de contrato", finished(null), input],
    ["saldo condonado", finished({ total: 650000, writeOff: { amount: 1 } }), input],
    ["el total cambió mientras tanto", finished({ total: 700000 }), input],
    ["mismo total", finished({ total: 650000 }), { ...input, total: "650.000" }],
    ["total en cero", finished({ total: 650000 }), { ...input, total: "0" }],
    ["total ilegible", finished({ total: 650000 }), { ...input, total: "abc" }],
    ["sin motivo", finished({ total: 650000 }), { ...input, reason: " " }],
  ])("rechaza: %s", async (_name, rental, data) => {
    prismaMock.rental.findUnique.mockResolvedValue(rental);
    expect((await correctRentalTotal("r1", data)).error).toBeTruthy();
    expect(prismaMock.rental.update).not.toHaveBeenCalled();
    expect(prismaMock.rentalPriceEdit.create).not.toHaveBeenCalled();
  });
});
