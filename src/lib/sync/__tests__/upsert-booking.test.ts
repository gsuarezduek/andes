import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    rental: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    rentalTotalChange: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    vehicle: { findFirst: vi.fn() },
    wpPaymentMethod: { findUnique: vi.fn(), upsert: vi.fn() },
    cashMovement: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/commissions-sync", () => ({ syncCommission: vi.fn(), deleteCommissionOf: vi.fn() }));
// La facturación automática se prueba aparte (invoicing-rules.test.ts).
vi.mock("@/lib/auto-invoice", () => ({ syncAutoInvoice: vi.fn() }));

const { autoUnverifyRentalMock } = vi.hoisted(() => ({ autoUnverifyRentalMock: vi.fn() }));
vi.mock("@/lib/rental-verification-server", () => ({ autoUnverifyRental: autoUnverifyRentalMock }));

// La elección de unidad se prueba aparte (unit-assignment-plan.test.ts).
const { planAutoAssignmentMock, relocateMock, resolveWebUnitMock } = vi.hoisted(() => ({
  planAutoAssignmentMock: vi.fn(),
  relocateMock: vi.fn(),
  resolveWebUnitMock: vi.fn(),
}));
vi.mock("@/lib/sync/unit-assignment", () => ({
  planAutoAssignment: planAutoAssignmentMock,
  relocateClashingAutoAssignments: relocateMock,
  resolveWebUnit: resolveWebUnitMock,
}));

const { logSyncVehicleChangeMock } = vi.hoisted(() => ({ logSyncVehicleChangeMock: vi.fn() }));
vi.mock("@/lib/rental-vehicle-changes", () => ({
  logSyncVehicleChange: logSyncVehicleChangeMock,
  vehicleLabels: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, `Auto ${id}`]))),
}));

import { upsertBooking } from "@/lib/sync/booking-upsert";
import type { RawBooking } from "@/lib/sync/types";
import { vikRentCarUnixToUtc } from "@/lib/datetime";

let tx: {
  cashMovement: { create: ReturnType<typeof vi.fn> };
  rental: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  rentalExtension: { create: ReturnType<typeof vi.fn> };
};

function baseBooking(overrides: Partial<RawBooking> = {}): RawBooking {
  return {
    wpBookingId: 2997,
    status: "confirmed",
    idcar: null,
    carindex: null,
    startUnix: 1_700_000_000,
    endUnix: 1_700_100_000, // misma fecha de devolución que la reserva existente por default
    createdUnix: null,
    days: 3,
    lang: null,
    clientName: "Juan Pérez",
    clientEmail: null,
    clientPhone: null,
    clientDocNumber: null,
    clientCountry: null,
    custData: null,
    orderTotal: 100_000,
    paid: 20_000,
    carCost: null,
    carName: null,
    pickupPlace: null,
    returnPlace: null,
    optionals: null,
    paymentMethod: null,
    couponCode: null,
    ...overrides,
  };
}

function existingRental(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    status: "active",
    endAt: vikRentCarUnixToUtc(1_700_100_000),
    datesEditedAt: null,
    clientEditedAt: null,
    bookingTotal: { toString: () => "100000" },
    bookingPaid: { toString: () => "20000" },
    bookingPaidImportedAmount: { toString: () => "20000" },
    // Lo que tiene la web (v216), igual que `baseBooking`.
    bookingStartAt: vikRentCarUnixToUtc(1_700_000_000),
    bookingEndAt: vikRentCarUnixToUtc(1_700_100_000),
    bookingWpCarId: null,
    bookingCarIndex: null,
    inspections: [{ id: "insp1" }],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tx = {
    cashMovement: { create: vi.fn().mockResolvedValue({ id: "cm1" }) },
    rental: {
      findUnique: vi.fn().mockResolvedValue({ pricing: null }),
      update: vi.fn().mockResolvedValue({}),
    },
    rentalExtension: { create: vi.fn() },
  };
  prismaMock.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
  prismaMock.wpPaymentMethod.findUnique.mockResolvedValue(null);
  prismaMock.wpPaymentMethod.upsert.mockResolvedValue({});
  prismaMock.vehicle.findFirst.mockResolvedValue(null);
  planAutoAssignmentMock.mockResolvedValue(null);
  // Por default la unidad de la web está libre: gana la web.
  resolveWebUnitMock.mockImplementation(async (webUnitId: string) => ({ vehicleId: webUnitId, autoAssigned: false }));
  prismaMock.rental.update.mockResolvedValue({});
  prismaMock.rentalTotalChange.findFirst.mockResolvedValue(null);
});

describe("upsertBooking — reserva ya en flujo físico (active/finished o con inspección)", () => {
  it("trae un pago nuevo cargado en VikRentCar aunque el alquiler ya esté activo (regresión: antes solo se traía 1 vez)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(existingRental());

    const outcome = await upsertBooking(baseBooking({ paid: 35_000 }));

    expect(outcome).toBe("updated");
    // Actualiza el dato de referencia bookingPaid.
    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { bookingTotal: 100_000, bookingPaid: 35_000 },
    });
    // E importa la diferencia ($15.000) a Caja, tal como la primera vez.
    expect(tx.cashMovement.create).toHaveBeenCalledOnce();
    expect(tx.cashMovement.create.mock.calls[0][0].data.amount).toBe(15_000);
  });

  it("trae un SEGUNDO pago nuevo en una corrida posterior sobre la misma reserva activa (el bug reportado)", async () => {
    // 1ª corrida: ya había 20.000 importados.
    prismaMock.rental.findUnique.mockResolvedValue(existingRental());
    const first = await upsertBooking(baseBooking({ paid: 35_000 }));
    expect(first).toBe("updated");
    expect(tx.cashMovement.create.mock.calls[0][0].data.amount).toBe(15_000);

    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
    tx.cashMovement.create.mockResolvedValue({ id: "cm2" });

    // 2ª corrida: el dueño cargó otro pago más en la web (ahora 50.000 en total).
    prismaMock.rental.findUnique.mockResolvedValue(
      existingRental({ bookingPaid: { toString: () => "35000" }, bookingPaidImportedAmount: { toString: () => "35000" } }),
    );
    const second = await upsertBooking(baseBooking({ paid: 50_000 }));

    expect(second).toBe("updated");
    expect(tx.cashMovement.create).toHaveBeenCalledOnce();
    expect(tx.cashMovement.create.mock.calls[0][0].data.amount).toBe(15_000);
  });

  it("anota las fechas y la unidad que tiene la web en una reserva entregada (v216)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(existingRental({ bookingStartAt: null, bookingEndAt: null }));

    await upsertBooking(baseBooking({ idcar: 5, carindex: 2 }));

    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: {
        bookingStartAt: vikRentCarUnixToUtc(1_700_000_000),
        bookingEndAt: vikRentCarUnixToUtc(1_700_100_000),
        bookingWpCarId: 5,
        bookingCarIndex: 2,
      },
    });
  });

  it("no toca nada y devuelve skipped si no cambió ni el pago ni el total ni la fecha", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(existingRental());

    const outcome = await upsertBooking(baseBooking({ paid: 20_000, orderTotal: 100_000 }));

    expect(outcome).toBe("skipped");
    expect(prismaMock.rental.update).not.toHaveBeenCalled();
    expect(tx.cashMovement.create).not.toHaveBeenCalled();
  });

  it("trae el lugar de devolución cambiado en VikRentCar en una reserva activa (el de retiro no)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      existingRental({ bookingPickupPlace: "Oficina", bookingReturnPlace: "Oficina", placesEditedAt: null }),
    );

    const outcome = await upsertBooking(baseBooking({ pickupPlace: "Hotel", returnPlace: "Aeropuerto" }));

    expect(outcome).toBe("updated");
    expect(prismaMock.rental.update).toHaveBeenCalledOnce();
    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { bookingReturnPlace: "Aeropuerto" },
    });
  });

  it("no pisa un lugar de devolución corregido a mano en Andes (placesEditedAt)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      existingRental({ bookingReturnPlace: "Hotel", placesEditedAt: new Date("2026-01-01") }),
    );

    const outcome = await upsertBooking(baseBooking({ returnPlace: "Aeropuerto" }));

    expect(outcome).toBe("skipped");
    expect(prismaMock.rental.update).not.toHaveBeenCalled();
  });

  it("no borra el lugar de devolución si el plugin no lo manda", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      existingRental({ bookingReturnPlace: "Oficina", placesEditedAt: null }),
    );

    const outcome = await upsertBooking(baseBooking({ returnPlace: null }));

    expect(outcome).toBe("skipped");
    expect(prismaMock.rental.update).not.toHaveBeenCalled();
  });

  it("no cambia el lugar de devolución de una reserva finalizada", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      existingRental({ status: "finished", bookingReturnPlace: "Oficina", placesEditedAt: null }),
    );

    const outcome = await upsertBooking(baseBooking({ returnPlace: "Aeropuerto" }));

    expect(outcome).toBe("skipped");
    expect(prismaMock.rental.update).not.toHaveBeenCalled();
  });

  it("no toca fechas/vehículo de una reserva finalizada, pero sigue trayendo el pago", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(existingRental({ status: "finished", inspections: [{ id: "insp1" }] }));

    const outcome = await upsertBooking(baseBooking({ paid: 40_000, endUnix: 1_900_000_000 }));

    expect(outcome).toBe("updated");
    // La fecha de devolución NO se actualiza fuera del caso de extensión de un
    // alquiler `active` — solo se actualiza bookingPaid/bookingTotal.
    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { bookingTotal: 100_000, bookingPaid: 40_000 },
    });
  });
});

describe("upsertBooking — cambio de total con el contrato ya cargado", () => {
  const withContract = (overrides: Record<string, unknown> = {}) =>
    existingRental({ pricing: { total: 90_000, paid: 20_000, balance: 70_000 }, ...overrides });

  it("deja un aviso con la diferencia y no toca el contrato", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(withContract());

    const outcome = await upsertBooking(baseBooking({ orderTotal: 130_000 }));

    expect(outcome).toBe("updated");
    expect(prismaMock.rentalTotalChange.create).toHaveBeenCalledWith({
      data: { rentalId: "r1", previousTotal: 100_000, newTotal: 130_000 },
    });
    // El sync sigue sin escribir `pricing`: solo el dato de referencia.
    expect(prismaMock.rental.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { bookingTotal: 130_000, bookingPaid: 20_000 },
    });
  });

  it("también avisa en una reserva finalizada (cargaron el costo en la web después de devolver)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(withContract({ status: "finished" }));

    await upsertBooking(baseBooking({ orderTotal: 130_000 }));

    expect(prismaMock.rentalTotalChange.create).toHaveBeenCalledOnce();
  });

  it("si el total vuelve a cambiar, actualiza el mismo aviso en vez de crear otro", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(withContract({ bookingTotal: { toString: () => "130000" } }));
    prismaMock.rentalTotalChange.findFirst.mockResolvedValue({ id: "tc1", previousTotal: { toString: () => "100000" } });

    await upsertBooking(baseBooking({ orderTotal: 150_000 }));

    expect(prismaMock.rentalTotalChange.create).not.toHaveBeenCalled();
    expect(prismaMock.rentalTotalChange.update).toHaveBeenCalledWith({ where: { id: "tc1" }, data: { newTotal: 150_000 } });
  });

  it("si el total vuelve al original, borra el aviso (oficina → aeropuerto → oficina)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(withContract({ bookingTotal: { toString: () => "130000" } }));
    prismaMock.rentalTotalChange.findFirst.mockResolvedValue({ id: "tc1", previousTotal: { toString: () => "100000" } });

    await upsertBooking(baseBooking({ orderTotal: 100_000 }));

    expect(prismaMock.rentalTotalChange.delete).toHaveBeenCalledWith({ where: { id: "tc1" } });
    expect(prismaMock.rentalTotalChange.update).not.toHaveBeenCalled();
  });

  it("no avisa si en la misma corrida se detectó una extensión: la diferencia es ese cobro", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(withContract());

    await upsertBooking(baseBooking({ orderTotal: 130_000, endUnix: 1_700_400_000 }));

    expect(tx.rentalExtension.create).toHaveBeenCalledOnce();
    expect(prismaMock.rentalTotalChange.create).not.toHaveBeenCalled();
  });

  it("no avisa sin contrato: el saldo ya usa el total de VikRentCar y se actualiza solo", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(existingRental({ pricing: { paid: 20_000 } }));

    await upsertBooking(baseBooking({ orderTotal: 130_000 }));

    expect(prismaMock.rentalTotalChange.create).not.toHaveBeenCalled();
  });

  it("no avisa si el plugin no manda el total (grupo Económico apagado)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(withContract());

    await upsertBooking(baseBooking({ orderTotal: null, paid: 20_000 }));

    expect(prismaMock.rentalTotalChange.create).not.toHaveBeenCalled();
  });
});

function reservedRental(overrides: Record<string, unknown> = {}) {
  return existingRental({
    status: "reserved",
    inspections: [],
    startAt: vikRentCarUnixToUtc(1_700_000_000),
    bookingPickupPlace: "Oficina Mendoza",
    bookingReturnPlace: "Aeropuerto",
    placesEditedAt: null,
    ...overrides,
  });
}

describe("upsertBooking — reserva todavía reservada (no entregada)", () => {
  it("sin ediciones manuales, trae la fecha y el lugar normalmente", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental());

    const outcome = await upsertBooking(
      baseBooking({ pickupPlace: "Aeropuerto Mendoza", returnPlace: "Oficina Mendoza" }),
    );

    expect(outcome).toBe("updated");
    expect(prismaMock.rental.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "r1" },
        data: expect.objectContaining({
          startAt: vikRentCarUnixToUtc(1_700_000_000),
          endAt: vikRentCarUnixToUtc(1_700_100_000),
          bookingPickupPlace: "Aeropuerto Mendoza",
          bookingReturnPlace: "Oficina Mendoza",
        }),
      }),
    );
  });

  it("trae el código de cupón de VikRentCar (orders.coupon → bookingCouponCode)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental());

    const outcome = await upsertBooking(baseBooking({ couponCode: "ANDESHOSTING" }));

    expect(outcome).toBe("updated");
    expect(prismaMock.rental.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "r1" },
        data: expect.objectContaining({ bookingCouponCode: "ANDESHOSTING" }),
      }),
    );
  });

  it("trae los comprobantes de pago subidos en la web (v177)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental());

    await upsertBooking(baseBooking({ receipts: [{ id: 7, ts: 1800000000, mime: "image/jpeg", locked: true }] }));

    expect(prismaMock.rental.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bookingReceipts: [{ id: 7, uploadedAt: new Date(1800000000 * 1000).toISOString(), mime: "image/jpeg", locked: true }],
        }),
      }),
    );
  });

  it("no toca los comprobantes si la fuente no los trae (plugin viejo o grupo Económico apagado)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental());

    await upsertBooking(baseBooking({ receipts: null }));

    const data = prismaMock.rental.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("bookingReceipts");
  });

  it("con datesEditedAt (hora corregida a mano): no pisa startAt/endAt, pero sí el lugar", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ datesEditedAt: new Date("2026-01-01") }));

    const outcome = await upsertBooking(
      baseBooking({ endUnix: 1_900_000_000, pickupPlace: "Aeropuerto Mendoza", returnPlace: "Oficina Mendoza" }),
    );

    expect(outcome).toBe("updated");
    const data = prismaMock.rental.update.mock.calls[0][0].data;
    expect(data.startAt).toBeUndefined();
    expect(data.endAt).toBeUndefined();
    expect(data.bookingPickupPlace).toBe("Aeropuerto Mendoza");
    expect(data.bookingReturnPlace).toBe("Oficina Mendoza");
  });

  it("con placesEditedAt (lugar corregido a mano): no pisa el lugar, pero sí la fecha", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ placesEditedAt: new Date("2026-01-01") }));

    const outcome = await upsertBooking(
      baseBooking({ endUnix: 1_900_000_000, pickupPlace: "Aeropuerto Mendoza", returnPlace: "Oficina Mendoza" }),
    );

    expect(outcome).toBe("updated");
    const data = prismaMock.rental.update.mock.calls[0][0].data;
    expect(data.endAt).toEqual(vikRentCarUnixToUtc(1_900_000_000));
    expect(data.bookingPickupPlace).toBeUndefined();
    expect(data.bookingReturnPlace).toBeUndefined();
  });

  it("sin edición manual, trae la info de la reserva (custdata)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ bookingNoteEditedAt: null }));

    await upsertBooking(baseBooking({ custData: "Vuelo AR1234" }));

    expect(prismaMock.rental.update.mock.calls[0][0].data.bookingNote).toBe("Vuelo AR1234");
  });

  it("con bookingNoteEditedAt (info editada a mano): no pisa la info de la reserva", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ bookingNoteEditedAt: new Date("2026-01-01") }));

    await upsertBooking(baseBooking({ custData: "Vuelo AR1234" }));

    const data = prismaMock.rental.update.mock.calls[0][0].data;
    expect(data.bookingNote).toBeUndefined();
    expect("bookingNote" in data).toBe(false);
  });
});

describe("upsertBooking — asignación automática de unidad (v133)", () => {
  it("reserva nueva sin unidad de la web: guarda la unidad que eligió el sync", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(null);
    prismaMock.rental.create.mockResolvedValue({ id: "new1" });
    planAutoAssignmentMock.mockResolvedValue({ vehicleId: "u2", autoAssigned: true });

    await upsertBooking(baseBooking({ idcar: 21, carindex: null }));

    expect(planAutoAssignmentMock).toHaveBeenCalledWith({ vehicleId: null, autoAssigned: false }, 21, {
      startAt: vikRentCarUnixToUtc(1_700_000_000),
      endAt: vikRentCarUnixToUtc(1_700_100_000),
    });
    const data = prismaMock.rental.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ vehicleId: "u2", vehicleAutoAssigned: true, bookingWpCarId: 21 });
    expect(relocateMock).not.toHaveBeenCalled();
  });

  it("reserva nueva con unidad de la web: la usa y reubica las automáticas que chocan", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(null);
    prismaMock.rental.create.mockResolvedValue({ id: "new1" });
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(planAutoAssignmentMock).not.toHaveBeenCalled();
    expect(prismaMock.rental.create.mock.calls[0][0].data).toMatchObject({ vehicleId: "u1", vehicleAutoAssigned: false });
    expect(relocateMock).toHaveBeenCalledWith("u1", expect.any(Object), "new1");
  });

  it("reserva existente sin vehículo: el sync le asigna una unidad", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ vehicleId: null, vehicleAutoAssigned: false }));
    planAutoAssignmentMock.mockResolvedValue({ vehicleId: "u3", autoAssigned: true });

    await upsertBooking(baseBooking({ idcar: 21 }));

    expect(prismaMock.rental.update.mock.calls[0][0].data).toMatchObject({
      vehicleId: "u3",
      vehicleAutoAssigned: true,
      bookingWpCarId: 21,
    });
  });

  it("si el sync no tiene nada que cambiar, no toca el vehículo", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ vehicleId: "u1", vehicleAutoAssigned: false }));

    await upsertBooking(baseBooking({ idcar: 21 }));

    expect("vehicleId" in prismaMock.rental.update.mock.calls[0][0].data).toBe(false);
  });

  it("con el auto elegido a mano (vehicleEditedAt) no asigna ni reubica", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      reservedRental({ vehicleId: null, vehicleAutoAssigned: false, vehicleEditedAt: new Date("2026-01-01") }),
    );
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(planAutoAssignmentMock).not.toHaveBeenCalled();
    expect(relocateMock).not.toHaveBeenCalled();
    expect("vehicleId" in prismaMock.rental.update.mock.calls[0][0].data).toBe(false);
  });

  it("corregir los datos del cliente (clientEditedAt) no fija la unidad automática (v187)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(
      reservedRental({ vehicleId: "u1", vehicleAutoAssigned: true, clientEditedAt: new Date("2026-01-01") }),
    );
    planAutoAssignmentMock.mockResolvedValue({ vehicleId: "u2", autoAssigned: true });

    await upsertBooking(baseBooking({ idcar: 21 }));

    const data = prismaMock.rental.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ vehicleId: "u2", vehicleAutoAssigned: true });
    // Los datos del cliente siguen sin pisarse.
    expect("clientName" in data).toBe(false);
  });

  it("deja en el historial la unidad que eligió el sync al importar (v187)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(null);
    prismaMock.rental.create.mockResolvedValue({ id: "new1" });
    planAutoAssignmentMock.mockResolvedValue({ vehicleId: "u2", autoAssigned: true });

    await upsertBooking(baseBooking({ idcar: 21, carindex: null }));

    expect(logSyncVehicleChangeMock).toHaveBeenCalledWith({
      rentalId: "new1",
      fromVehicleId: null,
      toVehicleId: "u2",
      reason: "Asignada automáticamente: primera unidad libre del modelo.",
    });
  });

  it("si la unidad de la web está ocupada, el historial lo dice con el nombre de esa unidad (v187)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(null);
    prismaMock.rental.create.mockResolvedValue({ id: "new1" });
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });
    resolveWebUnitMock.mockResolvedValue({ vehicleId: "u2", autoAssigned: true });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(logSyncVehicleChangeMock.mock.calls[0][0].reason).toContain("(Auto u1) está ocupada en Andes");
  });

  it("al volver a la unidad de la web desde una del sync, el historial lo dice así", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ vehicleId: "u2", vehicleAutoAssigned: true }));
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(logSyncVehicleChangeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fromVehicleId: "u2",
        toVehicleId: "u1",
        reason: "Pasó a la unidad que eligió la web (está libre).",
      }),
    );
  });

  it("si el sync no cambia la unidad, no deja nada en el historial", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ vehicleId: "u1", vehicleAutoAssigned: false }));

    await upsertBooking(baseBooking({ idcar: 21 }));

    expect(logSyncVehicleChangeMock).not.toHaveBeenCalled();
  });

  it("la web manda una unidad para una reserva que tenía una automática: gana la web", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ vehicleId: "u2", vehicleAutoAssigned: true }));
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(prismaMock.rental.update.mock.calls[0][0].data).toMatchObject({ vehicleId: "u1", vehicleAutoAssigned: false });
    expect(relocateMock).toHaveBeenCalledWith("u1", expect.any(Object), "r1");
  });

  it("reserva nueva con unidad de la web ocupada en Andes: guarda la que eligió el sync y no reubica (v158)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(null);
    prismaMock.rental.create.mockResolvedValue({ id: "new1" });
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });
    resolveWebUnitMock.mockResolvedValue({ vehicleId: "u2", autoAssigned: true });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(resolveWebUnitMock).toHaveBeenCalledWith("u1", 21, { vehicleId: null, autoAssigned: false }, expect.any(Object));
    expect(prismaMock.rental.create.mock.calls[0][0].data).toMatchObject({ vehicleId: "u2", vehicleAutoAssigned: true });
    expect(relocateMock).not.toHaveBeenCalled();
  });

  it("reserva existente con unidad de la web ocupada en Andes: pasa a otra y no reubica (v158)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(reservedRental({ vehicleId: "u1", vehicleAutoAssigned: false }));
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: "u1" });
    resolveWebUnitMock.mockResolvedValue({ vehicleId: null, autoAssigned: false });

    await upsertBooking(baseBooking({ idcar: 21, carindex: 1 }));

    expect(resolveWebUnitMock).toHaveBeenCalledWith(
      "u1",
      21,
      { rentalId: "r1", vehicleId: "u1", autoAssigned: false },
      expect.any(Object),
    );
    expect(prismaMock.rental.update.mock.calls[0][0].data).toMatchObject({ vehicleId: null, vehicleAutoAssigned: false });
    expect(relocateMock).not.toHaveBeenCalled();
  });

  it("con la hora corregida a mano, revisa la unidad con las fechas de Andes", async () => {
    const editedStart = new Date("2026-03-01T12:00:00Z");
    const editedEnd = new Date("2026-03-05T12:00:00Z");
    prismaMock.rental.findUnique.mockResolvedValue(
      reservedRental({
        vehicleId: null,
        vehicleAutoAssigned: false,
        datesEditedAt: new Date("2026-01-01"),
        startAt: editedStart,
        endAt: editedEnd,
      }),
    );

    await upsertBooking(baseBooking({ idcar: 21 }));

    expect(planAutoAssignmentMock.mock.calls[0][2]).toEqual({ startAt: editedStart, endAt: editedEnd });
  });
});
