import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    rental: { findUnique: vi.fn(), update: vi.fn() },
    rentalNote: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
// Publicación en la web de las reservas manuales (v201): se prueba aparte.
vi.mock("@/lib/rental-web-hold/server", () => ({ scheduleRentalWebHold: vi.fn(), scheduleWebHoldById: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireAdmin: vi.fn(async () => ({ id: "admin1", name: "Gastón", role: "admin" })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { cancelRental } from "@/app/(app)/rentals/actions/cancel";

beforeEach(() => vi.clearAllMocks());

describe("cancelRental (v188)", () => {
  it("cancela una reserva sin entregar y deja una nota resuelta con el motivo", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });

    expect(await cancelRental("r1", "  no se presentó ")).toEqual({});

    expect(prismaMock.rental.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { status: "cancelled" } });
    const note = prismaMock.rentalNote.create.mock.calls[0][0].data;
    expect(note).toMatchObject({
      rentalId: "r1",
      text: "Reserva cancelada en Andes. Motivo: no se presentó",
      createdByName: "Gastón",
      resolvedByName: "Gastón",
    });
    expect(note.resolvedAt).toBeInstanceOf(Date);
  });

  it("sin motivo, la nota lo dice igual", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    await cancelRental("r1", "");
    expect(prismaMock.rentalNote.create.mock.calls[0][0].data.text).toBe("Reserva cancelada en Andes.");
  });

  it("no cancela un alquiler ya entregado ni una reserva con acta", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "active", inspections: [] });
    expect((await cancelRental("r1", "")).error).toBeDefined();
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [{ id: "i1" }] });
    expect((await cancelRental("r1", "")).error).toBeDefined();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
