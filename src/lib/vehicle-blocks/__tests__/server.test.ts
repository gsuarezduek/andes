import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { prismaMock, web, findOverlapMock } = vi.hoisted(() => ({
  prismaMock: {
    vehicle: { findUnique: vi.fn() },
    vehicleBlock: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
  web: { createWebBlock: vi.fn(), updateWebBlock: vi.fn(), releaseWebBlock: vi.fn() },
  findOverlapMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../web-client", () => web);
vi.mock("@/lib/rental-overlap", () => ({
  findOverlappingRental: findOverlapMock,
  overlapErrorMessage: () => "Ese vehículo ya tiene una reserva",
}));

import {
  createVehicleBlock,
  publishVehicleBlock,
  reconcileWebBlockOrders,
  releaseVehicleBlock,
  updateVehicleBlock,
} from "../server";

const start = new Date("2026-12-20T03:00:00Z");
const end = new Date("2026-12-22T03:00:00Z");
const actor = { id: "u1", name: "Ana" };

function block(over: Record<string, unknown> = {}) {
  return {
    id: "blk_abc123",
    vehicleId: "v1",
    startAt: start,
    endAt: end,
    reason: "Taller",
    wpOrderId: null,
    releasedAt: null,
    updatedAt: new Date("2026-12-12T10:00:00Z"),
    vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 2 },
    ...over,
  };
}

beforeEach(() => {
  // Los bloqueos de prueba son del 20 al 22/12/2026: «hoy» queda fijo antes, para que no venzan.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T12:00:00Z"));
  vi.clearAllMocks();
  findOverlapMock.mockResolvedValue(null);
  prismaMock.vehicle.findUnique.mockResolvedValue({ archivedAt: null });
  prismaMock.vehicleBlock.create.mockResolvedValue({ id: "blk_abc123" });
  prismaMock.vehicleBlock.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createVehicleBlock", () => {
  it("guarda el bloqueo y lo publica en la web con la unidad del auto", async () => {
    prismaMock.vehicleBlock.findUnique.mockResolvedValue(block());
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3600 });

    const res = await createVehicleBlock({ vehicleId: "v1", startAt: start, endAt: end, reason: " Taller " }, actor);

    expect(res).toEqual({ id: "blk_abc123" });
    expect(prismaMock.vehicleBlock.create.mock.calls[0][0].data).toMatchObject({ reason: "Taller", createdByName: "Ana" });
    expect(web.createWebBlock).toHaveBeenCalledWith(
      expect.objectContaining({ ref: "blk_abc123", idcar: 5, carindex: 2, note: "Taller", author: "Ana" }),
    );
    expect(prismaMock.vehicleBlock.updateMany.mock.calls[0][0].data).toMatchObject({ webStatus: "synced", wpOrderId: 3600 });
  });

  it("no lo crea si el auto ya está ocupado en Andes", async () => {
    findOverlapMock.mockResolvedValue({ clientName: "Juan", startAt: start, endAt: end });
    const res = await createVehicleBlock({ vehicleId: "v1", startAt: start, endAt: end, reason: "Taller" }, actor);
    expect(res).toEqual({ error: "Ese vehículo ya tiene una reserva" });
    expect(prismaMock.vehicleBlock.create).not.toHaveBeenCalled();
  });

  it("pide motivo y fechas en orden", async () => {
    expect(await createVehicleBlock({ vehicleId: "v1", startAt: start, endAt: end, reason: "  " }, actor)).toEqual({
      error: "Escribí el motivo del bloqueo.",
    });
    expect(await createVehicleBlock({ vehicleId: "v1", startAt: end, endAt: start, reason: "x" }, actor)).toEqual({
      error: "El fin del bloqueo tiene que ser después del inicio.",
    });
  });

  it("si la web tiene la unidad ocupada, queda en Andes con el motivo", async () => {
    prismaMock.vehicleBlock.findUnique.mockResolvedValue(block());
    web.createWebBlock.mockResolvedValue({ ok: false, kind: "unavailable", message: "Esa unidad ya está ocupada en la web (orden #3555)." });

    await createVehicleBlock({ vehicleId: "v1", startAt: start, endAt: end, reason: "Taller" }, actor);

    expect(prismaMock.vehicleBlock.updateMany.mock.calls[0][0].data).toEqual({
      webStatus: "failed",
      webError: "Esa unidad ya está ocupada en la web (orden #3555).",
    });
  });
});

describe("publishVehicleBlock", () => {
  it("un auto de tercero queda solo en Andes, sin llamar a la web", async () => {
    prismaMock.vehicleBlock.findUnique.mockResolvedValue(block({ vehicle: { ownership: "third_party", wpCarId: null, wpCarIndex: null } }));
    await publishVehicleBlock("blk_abc123", "Ana");
    expect(web.createWebBlock).not.toHaveBeenCalled();
    expect(prismaMock.vehicleBlock.updateMany.mock.calls[0][0].data).toEqual({ webStatus: "skipped", webError: "El auto no está en la web." });
  });

  it("si cancelaron la orden a mano en VikRentCar, la vuelve a crear", async () => {
    prismaMock.vehicleBlock.findUnique
      .mockResolvedValueOnce(block({ wpOrderId: 3600 }))
      .mockResolvedValueOnce(block({ wpOrderId: null }));
    web.updateWebBlock.mockResolvedValue({ ok: false, kind: "gone", message: "Ese bloqueo se canceló en la web." });
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3700 });

    await publishVehicleBlock("blk_abc123", "Ana");

    expect(prismaMock.vehicleBlock.update).toHaveBeenCalledWith({
      where: { id: "blk_abc123" },
      data: { wpOrderId: null, webStatus: "pending" },
    });
    expect(web.createWebBlock).toHaveBeenCalledTimes(1);
    expect(prismaMock.vehicleBlock.updateMany.mock.calls.at(-1)![0].data).toMatchObject({ webStatus: "synced", wpOrderId: 3700 });
  });

  it("si el bloqueo cambió mientras se hablaba con la web, guarda la orden y publica de nuevo", async () => {
    const later = new Date("2026-12-12T10:05:00Z");
    prismaMock.vehicleBlock.findUnique
      .mockResolvedValueOnce(block())
      .mockResolvedValueOnce(block({ wpOrderId: 3600, updatedAt: later, endAt: new Date("2026-12-23T03:00:00Z") }));
    prismaMock.vehicleBlock.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    web.createWebBlock.mockResolvedValue({ ok: true, orderId: 3600 });
    web.updateWebBlock.mockResolvedValue({ ok: true, orderId: 3600 });

    await publishVehicleBlock("blk_abc123", "Ana");

    expect(prismaMock.vehicleBlock.update).toHaveBeenCalledWith({ where: { id: "blk_abc123" }, data: { wpOrderId: 3600 } });
    expect(web.updateWebBlock).toHaveBeenCalledWith(3600, expect.objectContaining({ endAt: new Date("2026-12-23T03:00:00Z") }));
  });

  it("liberar uno que ya no estaba en la web cuenta como liberado", async () => {
    prismaMock.vehicleBlock.findUnique.mockResolvedValue(block({ wpOrderId: 3600, releasedAt: new Date() }));
    web.releaseWebBlock.mockResolvedValue({ ok: false, kind: "gone", message: "No existe" });
    await publishVehicleBlock("blk_abc123", "Ana");
    expect(prismaMock.vehicleBlock.updateMany.mock.calls[0][0].data).toMatchObject({ webStatus: "synced", wpOrderId: 3600 });
  });
});

describe("updateVehicleBlock / releaseVehicleBlock", () => {
  it("al cambiar fechas, el propio bloqueo no cuenta como choque", async () => {
    prismaMock.vehicleBlock.findUnique
      .mockResolvedValueOnce({ vehicleId: "v1", releasedAt: null })
      .mockResolvedValue(block({ wpOrderId: 3600 }));
    web.updateWebBlock.mockResolvedValue({ ok: true, orderId: 3600 });

    const res = await updateVehicleBlock("blk_abc123", { startAt: start, endAt: end, reason: "Taller" }, actor);

    expect(res).toEqual({ ok: true });
    expect(findOverlapMock).toHaveBeenCalledWith("v1", start, end, undefined, { excludeBlockId: "blk_abc123" });
  });

  it("no se libera dos veces", async () => {
    prismaMock.vehicleBlock.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await releaseVehicleBlock("blk_abc123", actor)).toEqual({ error: "Ese bloqueo ya se liberó o no existe." });
    expect(web.releaseWebBlock).not.toHaveBeenCalled();
  });
});

describe("reconcileWebBlockOrders", () => {
  const order = (status: string) => ({
    wpBookingId: 3600,
    status,
    andesBlockId: "blk_abc123",
  });

  it("guarda el número de orden si el alta se cortó antes de la respuesta", async () => {
    prismaMock.vehicleBlock.findMany.mockResolvedValue([{ id: "blk_abc123", wpOrderId: null, releasedAt: null }]);
    await reconcileWebBlockOrders([order("confirmed")] as never);
    expect(prismaMock.vehicleBlock.updateMany).toHaveBeenCalledWith({
      where: { id: "blk_abc123", wpOrderId: null },
      data: { wpOrderId: 3600, webStatus: "pending" },
    });
  });

  it("si se canceló a mano en VikRentCar, lo deja pendiente para volver a crearlo", async () => {
    prismaMock.vehicleBlock.findMany.mockResolvedValue([{ id: "blk_abc123", wpOrderId: 3600, releasedAt: null }]);
    await reconcileWebBlockOrders([order("cancelled")] as never);
    expect(prismaMock.vehicleBlock.update.mock.calls[0][0].data).toMatchObject({ wpOrderId: null, webStatus: "pending" });
  });

  it("un bloqueo ya liberado en Andes no se toca", async () => {
    prismaMock.vehicleBlock.findMany.mockResolvedValue([{ id: "blk_abc123", wpOrderId: 3600, releasedAt: new Date() }]);
    await reconcileWebBlockOrders([order("cancelled")] as never);
    expect(prismaMock.vehicleBlock.update).not.toHaveBeenCalled();
    expect(prismaMock.vehicleBlock.updateMany).not.toHaveBeenCalled();
  });
});
