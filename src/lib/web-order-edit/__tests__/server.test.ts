import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, web } = vi.hoisted(() => ({
  prismaMock: {
    rental: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    rentalWebEdit: { upsert: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
  web: { updateWebOrder: vi.fn(), cancelWebOrder: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/vehicle-blocks/web-client", () => web);

import { publishWebOrderEdit, syncWebOrderEdits } from "../server";

const start = new Date("2099-03-10T13:00:00Z");
const end = new Date("2099-03-13T13:00:00Z");
const newEnd = new Date("2099-03-15T13:00:00Z");

function rental(over: Record<string, unknown> = {}) {
  return {
    id: "r1",
    status: "reserved",
    wpBookingId: 3427,
    startAt: start,
    endAt: newEnd,
    datesEditedAt: new Date("2099-01-01T00:00:00Z"),
    vehicleEditedAt: null,
    priceEditedAt: null,
    bookingStartAt: start,
    bookingEndAt: end,
    bookingWpCarId: 5,
    bookingCarIndex: 2,
    bookingTotal: 300000,
    pricing: { total: 360000 },
    vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 2 },
    webEdit: null,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockResolvedValue([]);
  prismaMock.rentalWebEdit.upsert.mockResolvedValue({});
  prismaMock.rental.update.mockReturnValue("rental-update");
  prismaMock.rentalWebEdit.upsert.mockReturnValue("edit-upsert");
});

describe("publishWebOrderEdit", () => {
  it("manda fechas y total de Andes, y anota que la web ya los tiene", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(rental());
    web.updateWebOrder.mockResolvedValue({ ok: true, orderId: 3427 });

    await publishWebOrderEdit("r1", "Ana");

    expect(web.updateWebOrder).toHaveBeenCalledWith(3427, {
      startAt: start,
      endAt: newEnd,
      idcar: 5,
      carindex: 2,
      total: 360000,
      author: "Ana",
    });
    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { bookingStartAt: start, bookingEndAt: newEnd, bookingWpCarId: 5, bookingCarIndex: 2, bookingTotal: 360000 },
    });
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
  });

  it("si la web no tiene lugar, deja el error y no toca lo anotado", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(rental());
    web.updateWebOrder.mockResolvedValue({ ok: false, kind: "unavailable", message: "No quedan unidades libres" });

    await publishWebOrderEdit("r1", "Ana");

    expect(prismaMock.rental.update).not.toHaveBeenCalled();
    expect(prismaMock.rentalWebEdit.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { webStatus: "failed", webError: "No quedan unidades libres" } }),
    );
  });

  it("cancela en la web cuando se pidió", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      rental({ status: "cancelled", webEdit: { id: "e1", cancelRequested: true, webStatus: "pending", webError: null } }),
    );
    web.cancelWebOrder.mockResolvedValue({ ok: true, orderId: 3427 });

    await publishWebOrderEdit("r1", "Ana");

    expect(web.cancelWebOrder).toHaveBeenCalledWith(3427, "Ana");
    expect(prismaMock.rentalWebEdit.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ webStatus: "synced", webError: null }) }),
    );
  });

  it("una cancelación ya hecha no se repite", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      rental({ status: "cancelled", webEdit: { id: "e1", cancelRequested: true, webStatus: "synced", webError: null } }),
    );

    await publishWebOrderEdit("r1", "Ana");

    expect(web.cancelWebOrder).not.toHaveBeenCalled();
  });

  it("reserva manual: no hace nada", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(rental({ wpBookingId: null }));

    await publishWebOrderEdit("r1", "Ana");

    expect(web.updateWebOrder).not.toHaveBeenCalled();
    expect(prismaMock.rentalWebEdit.upsert).not.toHaveBeenCalled();
  });
});

describe("syncWebOrderEdits", () => {
  it("llama a la web solo por las reservas que tienen algo pendiente", async () => {
    const pending = rental();
    const same = rental({ id: "r2", endAt: end });
    prismaMock.rental.findMany.mockResolvedValue([pending, same]);
    prismaMock.rental.findUnique.mockResolvedValue(pending);
    web.updateWebOrder.mockResolvedValue({ ok: false, kind: "error", message: "timeout" });
    prismaMock.rentalWebEdit.findUnique.mockResolvedValue({ webStatus: "failed" });

    const res = await syncWebOrderEdits();

    expect(res).toEqual({ tried: 1, failed: 1 });
    expect(web.updateWebOrder).toHaveBeenCalledOnce();
  });
});
