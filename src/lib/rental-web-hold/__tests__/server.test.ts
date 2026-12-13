import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, web } = vi.hoisted(() => ({
  prismaMock: {
    rental: { findUnique: vi.fn() },
    rentalWebHold: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
  web: { createWebBlock: vi.fn(), updateWebBlock: vi.fn(), releaseWebBlock: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/vehicle-blocks/web-client", () => web);

import { enableRentalWebHold, publishRentalWebHold, reconcileRentalHoldOrders, syncRentalWebHolds } from "../server";
import { utcToVikRentCarUnix } from "@/lib/datetime";

const start = new Date("2099-12-20T13:00:00Z");
const end = new Date("2099-12-23T13:00:00Z");

function hold(over: Record<string, unknown> = {}, rentalOver: Record<string, unknown> = {}) {
  return {
    id: "hold_abc123",
    rentalId: "r1",
    wpOrderId: null,
    publishedCarId: null,
    publishedCarIndex: null,
    publishedStartAt: null,
    publishedEndAt: null,
    webStatus: "pending",
    webError: null,
    updatedAt: new Date("2026-12-12T10:00:00Z"),
    rental: {
      status: "reserved",
      startAt: start,
      endAt: end,
      wpBookingId: null,
      clientName: "Juan Pérez",
      vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 2 },
      ...rentalOver,
    },
    ...over,
  };
}

const live = { wpOrderId: 3700, publishedCarId: 5, publishedCarIndex: 2, publishedStartAt: start, publishedEndAt: end };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.rentalWebHold.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.rentalWebHold.update.mockResolvedValue({});
});

describe("publishRentalWebHold", () => {
  it("con solo el nombre cambiado, reenvía la misma orden con el cliente nuevo", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold({ ...live, webStatus: "synced" }, { clientName: "Juana Pérez" }));
    web.updateWebBlock.mockResolvedValue({ ok: true, orderId: 3700 });

    await publishRentalWebHold("hold_abc123", "Ana", { refreshName: true });

    expect(web.updateWebBlock).toHaveBeenCalledWith(
      3700,
      expect.objectContaining({ startAt: start, endAt: end, rental: { clientName: "Juana Pérez" } }),
    );
    expect(web.createWebBlock).not.toHaveBeenCalled();
  });

  it("sin cambios y sin pedir el nombre, no llama a la web", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold({ ...live, webStatus: "synced" }));

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(web.updateWebBlock).not.toHaveBeenCalled();
  });

  it("crea la orden con el cliente y guarda lo publicado", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold());
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3700 });

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(web.createWebBlock).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: "hold_abc123",
        idcar: 5,
        carindex: 2,
        startAt: start,
        endAt: end,
        author: "Ana",
        rental: { clientName: "Juan Pérez" },
        note: "Reserva de Juan Pérez cargada en Andes",
      }),
    );
    expect(prismaMock.rentalWebHold.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: "hold_abc123" },
      data: { webStatus: "synced", ...live },
    });
  });

  it("deja el error si la web tiene la unidad ocupada", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold());
    web.createWebBlock.mockResolvedValue({ ok: false, kind: "unavailable", message: "La unidad ya está reservada" });

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(prismaMock.rentalWebHold.updateMany.mock.calls[0][0].data).toEqual({
      webStatus: "failed",
      webError: "La unidad ya está reservada",
    });
  });

  it("actualiza las fechas de la orden", async () => {
    const later = new Date("2099-12-25T13:00:00Z");
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold(live, { endAt: later }));
    web.updateWebBlock.mockResolvedValue({ ok: true, orderId: 3700 });

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(web.updateWebBlock).toHaveBeenCalledWith(3700, expect.objectContaining({ ref: "hold_abc123", endAt: later }));
    expect(prismaMock.rentalWebHold.updateMany.mock.calls[0][0].data).toMatchObject({ publishedEndAt: later });
  });

  it("al cambiar de auto libera la orden vieja y crea otra", async () => {
    const moved = hold(live, { vehicle: { ownership: "own", wpCarId: 8, wpCarIndex: 1 } });
    prismaMock.rentalWebHold.findUnique
      .mockResolvedValueOnce(moved)
      .mockResolvedValueOnce({ ...moved, wpOrderId: null, publishedCarId: null, publishedCarIndex: null, publishedStartAt: null, publishedEndAt: null });
    web.releaseWebBlock.mockResolvedValue({ ok: true, orderId: 3700 });
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3701 });

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(web.releaseWebBlock).toHaveBeenCalledWith(3700, "hold_abc123", "Ana");
    expect(web.createWebBlock).toHaveBeenCalledWith(expect.objectContaining({ idcar: 8, carindex: 1 }));
    expect(prismaMock.rentalWebHold.updateMany.mock.calls.at(-1)![0].data).toMatchObject({
      wpOrderId: 3701,
      publishedCarId: 8,
    });
  });

  it("libera la orden al cancelar, aunque la web ya no la tenga", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold(live, { status: "cancelled" }));
    web.releaseWebBlock.mockResolvedValue({ ok: false, kind: "gone", message: "No existe" });

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(prismaMock.rentalWebHold.updateMany.mock.calls[0][0].data).toMatchObject({
      webStatus: "synced",
      webError: "La reserva está cancelada.",
      wpOrderId: null,
    });
  });

  it("si la cancelaron a mano en VikRentCar, la vuelve a crear", async () => {
    const later = new Date("2099-12-25T13:00:00Z");
    prismaMock.rentalWebHold.findUnique
      .mockResolvedValueOnce(hold(live, { endAt: later }))
      .mockResolvedValueOnce(hold({}, { endAt: later }));
    web.updateWebBlock.mockResolvedValue({ ok: false, kind: "gone", message: "Se canceló" });
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3702 });

    await publishRentalWebHold("hold_abc123", null);

    expect(prismaMock.rentalWebHold.update.mock.calls[0][0].data).toMatchObject({ wpOrderId: null, webStatus: "pending" });
    expect(web.createWebBlock).toHaveBeenCalled();
  });

  it("si la reserva cambió mientras hablaba con la web, guarda la orden y vuelve a mirar", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValueOnce(hold()).mockResolvedValueOnce(hold(live));
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3700 });
    prismaMock.rentalWebHold.updateMany.mockResolvedValueOnce({ count: 0 });

    await publishRentalWebHold("hold_abc123", "Ana");

    expect(prismaMock.rentalWebHold.update.mock.calls[0][0].data).toMatchObject({ wpOrderId: 3700 });
    expect(web.createWebBlock).toHaveBeenCalledTimes(1);
  });

  it("sin auto asignado no llama a la web y dice por qué", async () => {
    prismaMock.rentalWebHold.findUnique.mockResolvedValue(hold({}, { vehicle: null }));
    await publishRentalWebHold("hold_abc123", "Ana");
    expect(web.createWebBlock).not.toHaveBeenCalled();
    expect(prismaMock.rentalWebHold.updateMany.mock.calls[0][0].data).toMatchObject({ webStatus: "skipped" });
  });
});

describe("syncRentalWebHolds", () => {
  it("solo llama a la web por las que no coinciden con la reserva", async () => {
    prismaMock.rentalWebHold.findMany.mockResolvedValue([
      hold({ ...live, webStatus: "synced" }),
      hold({ id: "hold_other1", ...live, wpOrderId: 3800, webStatus: "synced" }, { status: "cancelled" }),
    ]);
    prismaMock.rentalWebHold.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "hold_other1"
        ? hold({ id: "hold_other1", ...live, wpOrderId: 3800 }, { status: "cancelled" })
        : hold({ ...live, webStatus: "synced" }),
    );
    web.releaseWebBlock.mockResolvedValue({ ok: true, orderId: 3800 });

    const res = await syncRentalWebHolds();

    expect(res).toEqual({ tried: 1, failed: 0 });
    expect(web.releaseWebBlock).toHaveBeenCalledWith(3800, "hold_other1", null);
    expect(web.createWebBlock).not.toHaveBeenCalled();
  });
});

describe("enableRentalWebHold", () => {
  it("no publica una reserva que ya viene de la web", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ origin: "vikrentcar", wpBookingId: 3500 });
    expect(await enableRentalWebHold("r1", "Ana")).toEqual({
      error: "Esta reserva ya viene de la web: tiene su propia orden en VikRentCar.",
    });
    expect(prismaMock.rentalWebHold.upsert).not.toHaveBeenCalled();
  });
});

describe("reconcileRentalHoldOrders", () => {
  const order = {
    wpBookingId: 3700,
    idcar: 5,
    carindex: 2,
    startUnix: utcToVikRentCarUnix(start),
    endUnix: utcToVikRentCarUnix(end),
    andesBlockId: "hold_abc123",
  };

  it("guarda la orden que se creó pero cuya respuesta se perdió", async () => {
    prismaMock.rentalWebHold.findMany.mockResolvedValue([{ id: "hold_abc123", wpOrderId: null }]);
    await reconcileRentalHoldOrders([{ ...order, status: "confirmed" }] as never);
    expect(prismaMock.rentalWebHold.updateMany.mock.calls[0][0].data).toEqual({
      wpOrderId: 3700,
      publishedCarId: 5,
      publishedCarIndex: 2,
      publishedStartAt: start,
      publishedEndAt: end,
      webStatus: "pending",
    });
  });

  it("olvida la orden cancelada a mano para volver a crearla", async () => {
    prismaMock.rentalWebHold.findMany.mockResolvedValue([{ id: "hold_abc123", wpOrderId: 3700 }]);
    await reconcileRentalHoldOrders([{ ...order, status: "cancelled" }] as never);
    expect(prismaMock.rentalWebHold.update.mock.calls[0][0].data).toMatchObject({ wpOrderId: null, webStatus: "pending" });
  });

  it("ignora las órdenes de bloqueos", async () => {
    prismaMock.rentalWebHold.findMany.mockResolvedValue([]);
    await reconcileRentalHoldOrders([{ ...order, andesBlockId: "blk_xyz789", status: "cancelled" }] as never);
    expect(prismaMock.rentalWebHold.update).not.toHaveBeenCalled();
  });
});
