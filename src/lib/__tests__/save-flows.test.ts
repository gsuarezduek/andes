import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { after } from "next/server";
import type { InspectionInput } from "@/lib/inspection-input";
import { formatDateTimeInput } from "@/lib/datetime";

// --- Mocks (hoisted para poder referenciarlos en vi.mock) ---
const { prismaMock, requireUserMock, actaMock, autoUnverifyMock } = vi.hoisted(() => ({
  prismaMock: {
    rental: { findUnique: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    vehicle: { findUnique: vi.fn(), update: vi.fn() },
    // Bloqueos del auto (v198): la entrega también los mira; sin ninguno acá.
    vehicleBlock: { findFirst: vi.fn(async () => null) },
    inspection: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  requireUserMock: vi.fn(),
  actaMock: vi.fn().mockResolvedValue(undefined),
  autoUnverifyMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
// Publicación en la web de las reservas manuales (v201): se prueba aparte.
vi.mock("@/lib/rental-web-hold/server", () => ({ scheduleRentalWebHold: vi.fn(), scheduleWebHoldById: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/acta", () => ({ generateAndSendActa: actaMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// La comisión automática se prueba aparte (commissions-sync.test.ts).
vi.mock("@/lib/commissions-sync", () => ({ syncCommission: vi.fn(), deleteCommissionOf: vi.fn() }));
// La facturación automática se prueba aparte (invoicing-rules.test.ts).
vi.mock("@/lib/auto-invoice", () => ({ syncAutoInvoice: vi.fn() }));
// La desverificación automática se prueba aparte (rental-verification-server.test.ts).
vi.mock("@/lib/rental-verification-server", () => ({ autoUnverifyRental: autoUnverifyMock }));
// No ejecutamos el post-guardado asíncrono (acta/emails) en los tests.
vi.mock("next/server", () => ({ after: vi.fn() }));
// La resolución real de la versión del contrato se prueba aparte (contract-text.test.ts);
// acá solo importa que lo que devuelve quede guardado en la inspección.
vi.mock("@/lib/contract-version", () => ({
  resolveSignedContractVersionId: vi.fn(async (requested?: string | null) => (requested === undefined ? "cv-current" : requested)),
}));

// El historial de cambios de auto se prueba aparte; acá solo si se registra.
const { logVehicleChangeMock } = vi.hoisted(() => ({ logVehicleChangeMock: vi.fn() }));
vi.mock("@/lib/rental-vehicle-changes", () => ({ logVehicleChange: logVehicleChangeMock }));

import { saveHandover } from "@/app/(app)/rentals/[id]/handover/actions";
import { saveReturn } from "@/app/(app)/rentals/[id]/return/actions";

/** tx capturado por la última llamada a $transaction, con spies para asertar. */
let tx: {
  inspection: { create: ReturnType<typeof vi.fn> };
  rental: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  vehicle: { update: ReturnType<typeof vi.fn> };
  rentalDocument: { createMany: ReturnType<typeof vi.fn> };
  cashMovement: { createMany: ReturnType<typeof vi.fn> };
  rentalNote: { create: ReturnType<typeof vi.fn> };
  rentalPriceEdit: { create: ReturnType<typeof vi.fn> };
};

/** `rental.pricing` que ve la transacción (pagos ya guardados en la reserva). */
let txSavedPricing: unknown = null;

function wireTransaction(inspectionId = "insp1") {
  prismaMock.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => {
    tx = {
      inspection: { create: vi.fn().mockResolvedValue({ id: inspectionId }) },
      rental: {
        findUnique: vi.fn().mockResolvedValue({ pricing: txSavedPricing }),
        update: vi.fn().mockResolvedValue({}),
      },
      vehicle: { update: vi.fn().mockResolvedValue({}) },
      rentalDocument: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
      cashMovement: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
      rentalNote: { create: vi.fn().mockResolvedValue({}) },
      rentalPriceEdit: { create: vi.fn().mockResolvedValue({}) },
    };
    return cb(tx);
  });
}

const baseInput: InspectionInput = {
  rentalId: "r1",
  vehicleId: "v1",
  language: "es",
  clientName: "Juan Pérez",
  km: 10_500,
  fuelLevel: 8,
  checklist: { c1: "ok", c2: "fail" },
  newDamages: [],
  photoKeys: [],
  signatureKey: "draft/x/signature",
  signerName: "Juan Pérez",
};

beforeEach(() => {
  vi.clearAllMocks();
  requireUserMock.mockResolvedValue({ id: "user1", role: "empleado" });
  txSavedPricing = null;
  wireTransaction();
});

describe("saveHandover", () => {
  it("registra en el historial cuando se entrega otro auto que el asignado (v187)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [], vehicleId: "v9" });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    await saveHandover(baseInput);

    expect(logVehicleChangeMock).toHaveBeenCalledWith(
      expect.objectContaining({ rentalId: "r1", fromVehicleId: "v9", toVehicleId: "v1", source: "employee" }),
      tx,
    );
  });

  it("crea la inspección de entrega, activa el alquiler y marca el auto alquilado", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    const res = await saveHandover(baseInput);

    expect(res).toEqual({ ok: true, inspectionId: "insp1" });
    expect(tx.inspection.create).toHaveBeenCalledOnce();
    const inspArg = tx.inspection.create.mock.calls[0][0].data;
    expect(inspArg.type).toBe("handover");
    expect(inspArg.km).toBe(10_500);
    // El alquiler pasa a activo; el vehículo a alquilado con el km de entrega.
    expect(tx.rental.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "active" }) }));
    expect(tx.vehicle.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { status: "rented", currentKm: 10_500 } });
    expect(autoUnverifyMock).toHaveBeenCalledWith(tx, "r1", expect.any(String));
  });

  it("guarda la versión del contrato que el wizard le mostró al cliente", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    await saveHandover({ ...baseInput, contractVersionId: "cv-shown" });
    expect(tx.inspection.create.mock.calls[0][0].data.contractVersionId).toBe("cv-shown");

    // null = el cliente vio el texto original del sistema (no había versión guardada).
    wireTransaction();
    await saveHandover({ ...baseInput, contractVersionId: null });
    expect(tx.inspection.create.mock.calls[0][0].data.contractVersionId).toBeNull();
  });

  describe("hora real de salida (v293)", () => {
    const hour = 3_600_000;
    const agreed = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 2 * hour);
    const endAt = new Date(agreed.getTime() + 72 * hour);
    const actual = new Date(agreed.getTime() - 2 * hour);
    const reserved = { id: "r1", status: "reserved", inspections: [], vehicleId: "v1", startAt: agreed, endAt, bookingTotal: 300_000 };
    const wall = (d: Date) => formatDateTimeInput(d);

    beforeEach(() => {
      prismaMock.rental.findUnique.mockResolvedValue(reserved);
      prismaMock.rental.findFirst.mockResolvedValue(null);
      prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });
    });

    it("sin cargo: mueve el retiro, no la devolución, y no frena las extensiones del sync", async () => {
      const res = await saveHandover({ ...baseInput, pickup: { at: wall(actual), returnMode: "keep" } });
      expect(res.ok).toBe(true);
      const data = tx.rental.update.mock.calls[0][0].data;
      expect(data.startAt).toEqual(actual);
      expect(data.endAt).toEqual(endAt);
      expect(data).not.toHaveProperty("datesEditedAt");
      expect(tx.rentalNote.create.mock.calls[0][0].data).toMatchObject({ resolvedAt: expect.any(Date) });
      expect(tx.rentalPriceEdit.create).not.toHaveBeenCalled();
    });

    it("adelantar la devolución la corre y marca la fecha como editada", async () => {
      await saveHandover({ ...baseInput, pickup: { at: wall(actual), returnMode: "shift" } });
      const data = tx.rental.update.mock.calls[0][0].data;
      expect(data.endAt).toEqual(new Date(endAt.getTime() - 2 * hour));
      expect(data.datesEditedAt).toBeInstanceOf(Date);
    });

    it("cobrar deja el cargo aparte, el historial de precio y el descuento acordado", async () => {
      txSavedPricing = { total: 300_000, discount: { amount: 10_000 } };
      await saveHandover({
        ...baseInput,
        pricing: { total: 340_000 },
        pickup: { at: wall(actual), returnMode: "charge", charge: 40_000 },
      });
      expect(tx.rental.update.mock.calls[0][0].data.pricing).toMatchObject({
        total: 340_000,
        earlyPickupCharge: 40_000,
        discount: { amount: 10_000 },
      });
      expect(tx.rentalPriceEdit.create.mock.calls[0][0].data).toMatchObject({ previousTotal: 300_000, newTotal: 340_000 });
    });

    it("rechaza una hora futura; sin el dato no toca las fechas", async () => {
      const res = await saveHandover({ ...baseInput, pickup: { at: wall(agreed), returnMode: "keep" } });
      expect(res).toMatchObject({ ok: false, error: expect.stringContaining("futura") });
      await saveHandover(baseInput);
      expect(tx.rental.update.mock.calls[0][0].data).not.toHaveProperty("startAt");
      expect(tx.rentalNote.create).not.toHaveBeenCalled();
    });
  });

  it("rechaza si el alquiler no está reservado (inmutabilidad)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "active", inspections: [] });
    const res = await saveHandover(baseInput);
    expect(res.ok).toBe(false);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("rechaza si ya existe una entrega para el alquiler", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [{ id: "old" }] });
    const res = await saveHandover(baseInput);
    expect(res.ok).toBe(false);
  });

  it("rechaza si el alquiler no existe", async () => {
    prismaMock.rental.findUnique.mockResolvedValue(null);
    const res = await saveHandover(baseInput);
    expect(res.ok).toBe(false);
  });

  it("valida el payload (falta la firma)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    const res = await saveHandover({ ...baseInput, signatureKey: "" });
    expect(res.ok).toBe(false);
  });

  it("persiste los documentos del cliente como evidencia interna", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    const res = await saveHandover({
      ...baseInput,
      documents: [
        { kind: "license", key: "uploads/d1/documents/a.jpg", localId: "doc1" },
        { kind: "dni", key: "uploads/d1/documents/b.jpg", localId: "doc2" },
      ],
    });

    expect(res.ok).toBe(true);
    expect(tx.rentalDocument.createMany).toHaveBeenCalledOnce();
    const rows = tx.rentalDocument.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ rentalId: "r1", kind: "license", url: "uploads/d1/documents/a.jpg", uploadedById: "user1" });
  });

  it("no toca rentalDocument cuando no hay documentos", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });
    await saveHandover(baseInput);
    expect(tx.rentalDocument.createMany).not.toHaveBeenCalled();
  });

  it("persiste conductores adicionales y la licencia con su nombre", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    await saveHandover({
      ...baseInput,
      additionalDrivers: [{ name: "María Gómez" }],
      documents: [{ kind: "license", key: "uploads/d1/documents/m.jpg", localId: "doc3", holderName: "María Gómez" }],
    });

    // El nombre queda en el alquiler como conductor autorizado.
    expect(tx.rental.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ additionalDrivers: [{ name: "María Gómez" }] }) }),
    );
    // La foto de la licencia lleva holderName.
    const rows = tx.rentalDocument.createMany.mock.calls[0][0].data;
    expect(rows[0]).toMatchObject({ kind: "license", holderName: "María Gómez" });
  });

  it("persiste el desglose de pagos (con la aclaración de 'Otro') en rental.pricing", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    await saveHandover({
      ...baseInput,
      pricing: {
        total: 50_000,
        paid: 10_000,
        payments: [
          {
            methodId: "pm1",
            methodName: "Otro",
            amount: 10_000,
            adjustedAmount: 10_000,
            note: "Transferencia a cuenta personal del encargado",
          },
        ],
      },
    });

    const rentalArg = tx.rental.update.mock.calls[0][0].data;
    expect(rentalArg.pricing.payments).toHaveLength(1);
    expect(rentalArg.pricing.payments[0]).toMatchObject({
      methodName: "Otro",
      note: "Transferencia a cuenta personal del encargado",
    });

    // El pago queda también anotado como cobro en Caja, vinculado a la reserva.
    expect(tx.cashMovement.createMany).toHaveBeenCalledOnce();
    const movements = tx.cashMovement.createMany.mock.calls[0][0].data;
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: "income",
      amount: 10_000,
      paymentMethodName: "Otro",
      paymentMethodNote: "Transferencia a cuenta personal del encargado",
      rentalId: "r1",
      createdById: "user1",
    });
  });

  it("no crea movimientos de Caja cuando no hay pagos", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });
    await saveHandover(baseInput);
    expect(tx.cashMovement.createMany).not.toHaveBeenCalled();
  });

  it("no duplica en Caja un pago que ya tiene cashMovementId (cargado antes con 'Agregar pago' o importado del sync)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });
    txSavedPricing = {
      payments: [{ methodId: "pm1", methodName: "Efectivo", amount: 20_000, adjustedAmount: 20_000, cashMovementId: "cm_old" }],
      paid: 20_000,
    };

    await saveHandover({
      ...baseInput,
      pricing: {
        total: 50_000,
        paid: 30_000,
        payments: [
          // Ya tenía su movimiento en Caja (ej. "Agregar pago" antes de la entrega).
          { methodId: "pm1", methodName: "Efectivo", amount: 20_000, adjustedAmount: 20_000, cashMovementId: "cm_old" },
          // Nueva, cargada recién en el wizard.
          { methodId: "pm2", methodName: "Transferencia", amount: 10_000, adjustedAmount: 10_000 },
        ],
      },
    });

    // pricing.payments conserva las dos líneas (para "Paga"/el resumen).
    const rentalArg = tx.rental.update.mock.calls[0][0].data;
    expect(rentalArg.pricing.payments).toHaveLength(2);

    // Pero solo se crea movimiento para la que no tenía cashMovementId.
    expect(tx.cashMovement.createMany).toHaveBeenCalledOnce();
    const movements = tx.cashMovement.createMany.mock.calls[0][0].data;
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ amount: 10_000, paymentMethodName: "Transferencia" });
  });

  it("restaura una seña ya en Caja que el wizard mandó faltando (borrador viejo o 'Quitar') y recalcula el saldo", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });
    const sena = {
      methodId: "pm-card",
      methodName: "Tarjeta",
      adjustmentPercent: 10,
      amount: 22_500,
      adjustedAmount: 24_750,
      cashMovementId: "cm_sena",
    };
    txSavedPricing = { payments: [sena], paid: 22_500 };

    await saveHandover({
      ...baseInput,
      pricing: {
        total: 112_500,
        paid: 76_500,
        balance: 36_000,
        payments: [{ methodId: "pm1", methodName: "Efectivo", amount: 76_500, adjustedAmount: 76_500 }],
      },
    });

    const pricing = tx.rental.update.mock.calls[0][0].data.pricing;
    expect(pricing.payments).toHaveLength(2);
    expect(pricing.payments[0]).toMatchObject({ cashMovementId: "cm_sena", amount: 22_500 });
    expect(pricing.paid).toBe(99_000);
    expect(pricing.balance).toBe(13_500);

    // Solo la línea nueva crea su ingreso, y queda vinculada a él en el contrato.
    const movements = tx.cashMovement.createMany.mock.calls[0][0].data;
    expect(movements).toHaveLength(1);
    expect(pricing.payments[1].cashMovementId).toBe(movements[0].id);
  });

  it("registra el autor del daño (reportedById) en la inspección", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
    prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

    await saveHandover({
      ...baseInput,
      newDamages: [{ view: "top", posX: 0.5, posY: 0.5, description: "Rayón" }],
    });

    const inspArg = tx.inspection.create.mock.calls[0][0].data;
    expect(inspArg.damages.create[0]).toMatchObject({ description: "Rayón", reportedById: "user1" });
  });

  describe("avanzar sin señal (evidencia pendiente)", () => {
    it("confirma la entrega con la firma todavía sin subir y no dispara el acta todavía", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
      prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });

      const res = await saveHandover({
        ...baseInput,
        signatureKey: undefined,
        photoKeys: [],
        pendingEvidence: [{ kind: "signature", localId: "sig-local-1" }],
      });

      expect(res).toEqual({ ok: true, inspectionId: "insp1" });
      const inspArg = tx.inspection.create.mock.calls[0][0].data;
      expect(inspArg.signatureUrl).toBeNull();
      expect(inspArg.pendingEvidence).toEqual([{ kind: "signature", localId: "sig-local-1" }]);
      // El auto igual queda entregado (rental activo, vehículo alquilado): eso
      // no espera a que termine de subir la evidencia.
      expect(tx.rental.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "active" }) }));
      // El acta/email quedan para cuando `attachInspectionEvidence` complete el manifiesto.
      expect(after).not.toHaveBeenCalled();
    });

    it("rechaza si no hay firma subida ni pendiente", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
      const res = await saveHandover({ ...baseInput, signatureKey: undefined });
      expect(res.ok).toBe(false);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("dispara el acta de inmediato cuando no queda evidencia pendiente (comportamiento de siempre)", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "reserved", inspections: [] });
      prismaMock.vehicle.findUnique.mockResolvedValue({ id: "v1" });
      await saveHandover(baseInput);
      expect(after).toHaveBeenCalledOnce();
    });
  });
});

describe("saveReturn", () => {
  const returnInput: InspectionInput = { ...baseInput, km: 10_900 };

  it("cierra el alquiler, libera el auto y guarda el km de devolución", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      inspections: [{ id: "h1", type: "handover", km: 10_500 }],
    });

    const res = await saveReturn(returnInput);

    expect(res).toEqual({ ok: true, inspectionId: "insp1" });
    const inspArg = tx.inspection.create.mock.calls[0][0].data;
    expect(inspArg.type).toBe("return_");
    expect(tx.rental.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "finished" }) }));
    expect(tx.vehicle.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { status: "available", currentKm: 10_900 } });
    // Cambió plata (liquidación/pagos): una verificación previa deja de valer.
    expect(autoUnverifyMock).toHaveBeenCalledWith(tx, "r1", expect.any(String));
  });

  it("persiste la liquidación en la inspección de devolución", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      clientName: "Juan Pérez",
      inspections: [{ id: "h1", type: "handover", km: 10_500 }],
    });
    const settlement = {
      kmDriven: 400, includedKm: 0, extraKm: 0, extraKmRate: 0, extraKmCharge: 0,
      fuelMissingEighths: 2, fuelCharge: 5_000, damageCharges: [], damagesTotal: 0,
      subtotal: 5_000, deposit: 20_000, depositApplied: 5_000, balanceDue: 0,
      depositReturn: 15_000, method: "retencion_deposito" as const,
    };
    await saveReturn({ ...returnInput, settlement });
    const inspArg = tx.inspection.create.mock.calls[0][0].data;
    expect(inspArg.settlement).toMatchObject({ subtotal: 5_000, method: "retencion_deposito" });
    // Liquidación vieja (sin `payments`, compat): no crea nada en Caja.
    expect(tx.cashMovement.createMany).not.toHaveBeenCalled();
  });

  it("crea un cobro en Caja por cada pago anotado en la liquidación", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      clientName: "Juan Pérez",
      inspections: [{ id: "h1", type: "handover", km: 10_500 }],
    });
    const settlement = {
      kmDriven: 400, includedKm: 0, extraKm: 0, extraKmRate: 0, extraKmCharge: 0,
      fuelMissingEighths: 2, fuelCharge: 5_000, damageCharges: [], damagesTotal: 0,
      subtotal: 5_000, deposit: 0, depositApplied: 0, balanceDue: 5_000,
      depositReturn: 0,
      payments: [
        { methodId: "pm1", methodName: "Efectivo", amount: 5_000, adjustedAmount: 5_000 },
      ],
    };
    await saveReturn({ ...returnInput, settlement });

    expect(tx.cashMovement.createMany).toHaveBeenCalledOnce();
    const movements = tx.cashMovement.createMany.mock.calls[0][0].data;
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: "income",
      amount: 5_000,
      paymentMethodName: "Efectivo",
      rentalId: "r1",
      createdById: "user1",
    });
  });

  it("no duplica en Caja un pago de la liquidación que ya tiene cashMovementId", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      clientName: "Juan Pérez",
      inspections: [{ id: "h1", type: "handover", km: 10_500 }],
    });
    const settlement = {
      kmDriven: 400, includedKm: 0, extraKm: 0, extraKmRate: 0, extraKmCharge: 0,
      fuelMissingEighths: 2, fuelCharge: 5_000, damageCharges: [], damagesTotal: 0,
      subtotal: 5_000, deposit: 0, depositApplied: 0, balanceDue: 5_000,
      depositReturn: 0,
      payments: [
        { methodId: "pm1", methodName: "Efectivo", amount: 3_000, adjustedAmount: 3_000, cashMovementId: "cm_old" },
        { methodId: "pm2", methodName: "Transferencia", amount: 2_000, adjustedAmount: 2_000 },
      ],
    };
    await saveReturn({ ...returnInput, settlement });

    expect(tx.cashMovement.createMany).toHaveBeenCalledOnce();
    const movements = tx.cashMovement.createMany.mock.calls[0][0].data;
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ amount: 2_000, paymentMethodName: "Transferencia" });
  });

  describe("sincronización del contrato con la liquidación de la devolución", () => {
    // Antes de este fix, un cargo de la devolución (km extra/nafta/daños) que
    // se cobraba de verdad nunca se sumaba a `pricing.total` — el saldo
    // quedaba mal calculado para siempre (negativo si se cobró, o invisible
    // si no), aunque el cobro en Caja fuera correcto. Caso real: reserva de
    // Alejandro Solessi (cmu4dn6t5002zpj0pxyi22byi), corregida a mano en
    // producción el 12/10/2026.
    const settlementBase = {
      kmDriven: 550, includedKm: 400, extraKm: 150, extraKmRate: 200, extraKmCharge: 30_000,
      fuelMissingEighths: 0, fuelCharge: 0, damageCharges: [], damagesTotal: 0,
      subtotal: 30_000, deposit: 0, depositApplied: 0, balanceDue: 30_000,
      depositReturn: 0,
    };

    // Pagos de la entrega, tal como los deja `applyPayments` del paso
    // "Condiciones" (siempre suman exactamente `paid`).
    const handoverPayments = [
      { methodId: "pm0", methodName: "Transferencia", amount: 446_000, adjustedAmount: 446_000 },
    ];

    function pricingUpdateData() {
      const call = tx.rental.update.mock.calls.find((c) => c[0].data.pricing);
      return call?.[0].data.pricing;
    }

    it("suma el cargo de la liquidación al total, aunque todavía no se haya cobrado", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({
        id: "r1",
        status: "active",
        clientName: "Juan Pérez",
        pricing: { total: 446_000, paid: 446_000, balance: 0, payments: handoverPayments },
        inspections: [{ id: "h1", type: "handover", km: 10_500 }],
      });
      await saveReturn({ ...returnInput, settlement: settlementBase });

      // Antes el saldo hubiera quedado en 0 (invisible); ahora muestra el
      // pendiente real de $30.000, en vez de un falso "cobro de más" cuando
      // más tarde se cargue el pago aparte.
      expect(pricingUpdateData()).toMatchObject({ total: 476_000, paid: 446_000, balance: 30_000 });
    });

    it("si el cargo se cobra en la propia Liquidación, el pago también queda en pricing.payments (antes solo en el acta/Caja)", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({
        id: "r1",
        status: "active",
        clientName: "Juan Pérez",
        pricing: { total: 446_000, paid: 446_000, balance: 0, payments: handoverPayments },
        inspections: [{ id: "h1", type: "handover", km: 10_500 }],
      });
      const settlement = {
        ...settlementBase,
        payments: [{ methodId: "pm1", methodName: "Efectivo", amount: 30_000, adjustedAmount: 30_000 }],
      };
      await saveReturn({ ...returnInput, settlement });

      const pricing = pricingUpdateData();
      expect(pricing).toMatchObject({ total: 476_000, paid: 476_000, balance: 0 });
      // Conserva el pago de la entrega y suma el de la liquidación.
      expect(pricing.payments).toHaveLength(2);
      expect(pricing.payments[1]).toMatchObject({ methodName: "Efectivo", amount: 30_000 });
      // Y sigue quedando también como ingreso real en Caja.
      expect(tx.cashMovement.createMany).toHaveBeenCalledOnce();
    });

    it("no toca pricing si el contrato no tiene total cargado (nada que extender)", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({
        id: "r1",
        status: "active",
        clientName: "Juan Pérez",
        pricing: null,
        inspections: [{ id: "h1", type: "handover", km: 10_500 }],
      });
      await saveReturn({ ...returnInput, settlement: settlementBase });
      expect(pricingUpdateData()).toBeUndefined();
    });
  });

  it("recalcula la liquidación server-side en vez de confiar en los totales del cliente (SEC-03)", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      clientName: "Juan Pérez",
      pricing: { kmPerDay: 200, days: 2, extraKmRate: 100, deposit: 50_000 },
      inspections: [{ id: "h1", type: "handover", km: 10_000, fuelLevel: 8 }],
    });
    // Cliente manipulado: los importes editables (extraKmCharge/fuelCharge/
    // damageCharges/deposit) son reales, pero los totales derivados vienen
    // adulterados para esconder el saldo real (debería dar $10.000, no $0).
    const tamperedSettlement = {
      kmDriven: 500, includedKm: 400, extraKm: 100, extraKmRate: 100, extraKmCharge: 10_000,
      fuelMissingEighths: 0, fuelCharge: 0, damageCharges: [], damagesTotal: 0,
      subtotal: 0, // debería ser 10.000
      deposit: 50_000, depositApplied: 0, balanceDue: 0, // debería ser 10.000
      depositReturn: 50_000,
    };
    await saveReturn({ ...returnInput, km: 10_500, settlement: tamperedSettlement });

    const inspArg = tx.inspection.create.mock.calls[0][0].data;
    expect(inspArg.settlement).toMatchObject({
      extraKmCharge: 10_000,
      subtotal: 10_000,
      balanceDue: 10_000,
      depositReturn: 50_000,
    });
  });

  describe("devolución tardía", () => {
    // Pactada 10:00 (hora de Mendoza, UTC-3) del 10/03/2026.
    const END = new Date("2026-03-10T13:00:00.000Z");
    const START = new Date("2026-03-08T13:00:00.000Z");
    const lateRental = {
      id: "r1",
      status: "active",
      clientName: "Juan Pérez",
      startAt: START,
      endAt: END,
      pricing: { dailyRate: 50_000, extraHourPercent: 20, deposit: 0 },
      inspections: [{ id: "h1", type: "handover", km: 10_500, fuelLevel: 8 }],
    };
    const settlementBase = {
      kmDriven: 400, includedKm: 0, extraKm: 0, extraKmRate: 0, extraKmCharge: 0,
      fuelMissingEighths: 0, fuelCharge: 0, damageCharges: [], damagesTotal: 0,
      subtotal: 0, deposit: 0, depositApplied: 0, balanceDue: 0, depositReturn: 0,
    };

    beforeEach(() => {
      // El wizard manda la hora real de devolución; "hoy" para el guard de
      // "no puede ser futura" se fija al día siguiente de la devolución.
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-11T13:00:00.000Z"));
      prismaMock.rental.findUnique.mockResolvedValue(lateRental);
    });
    afterEach(() => vi.useRealTimers());

    it("guarda la hora real de devolución y recalcula el atraso desde endAt", async () => {
      await saveReturn({
        ...returnInput,
        returnedAt: "2026-03-10T12:00", // volvió 2 h tarde
        // Cliente manipulado: dice que no hubo atraso. Los días/horas no se
        // toman del payload, solo el importe.
        settlement: { ...settlementBase, lateDays: 0, lateHours: 0, lateCharge: 20_000 },
      });
      const inspArg = tx.inspection.create.mock.calls[0][0].data;
      expect(inspArg.returnedAt).toEqual(new Date("2026-03-10T15:00:00.000Z"));
      expect(inspArg.settlement).toMatchObject({
        lateDays: 0,
        lateHours: 2,
        lateCharge: 20_000,
        balanceDue: 20_000,
      });
    });

    it("la recepción tardía no infla el cargo: cuenta la hora declarada", async () => {
      // El caso que motivó la feature: el auto volvió 2 h tarde (12:00) pero
      // la recepción se hace 4 h tarde (14:00). Se cobran 2 h, no 4 — el cargo
      // sale de la hora declarada, no de cuándo se firma el acta.
      vi.setSystemTime(new Date("2026-03-10T17:00:00.000Z")); // 14:00 en Mendoza
      await saveReturn({
        ...returnInput,
        returnedAt: "2026-03-10T12:00",
        settlement: { ...settlementBase, lateCharge: 20_000 },
      });
      expect(tx.inspection.create.mock.calls[0][0].data.settlement).toMatchObject({ lateHours: 2 });
    });

    it("rechaza una hora de devolución futura", async () => {
      const res = await saveReturn({ ...returnInput, returnedAt: "2026-03-12T10:00" });
      expect(res.ok).toBe(false);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("rechaza una hora de devolución anterior al retiro", async () => {
      const res = await saveReturn({ ...returnInput, returnedAt: "2026-03-07T10:00" });
      expect(res.ok).toBe(false);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("sin hora declarada no inventa atraso (compat con borradores viejos)", async () => {
      await saveReturn({ ...returnInput, settlement: settlementBase });
      const inspArg = tx.inspection.create.mock.calls[0][0].data;
      expect(inspArg.returnedAt).toBeNull();
      expect(inspArg.settlement).toMatchObject({ lateDays: 0, lateHours: 0, lateCharge: 0 });
    });
  });

  it("rechaza km de devolución menor al de entrega", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      inspections: [{ id: "h1", type: "handover", km: 10_500 }],
    });
    const res = await saveReturn({ ...returnInput, km: 10_000 });
    expect(res.ok).toBe(false);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("rechaza si no hay entrega registrada", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "active", inspections: [] });
    const res = await saveReturn(returnInput);
    expect(res.ok).toBe(false);
  });

  it("rechaza si ya existe una devolución", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({
      id: "r1",
      status: "active",
      inspections: [
        { id: "h1", type: "handover", km: 10_500 },
        { id: "ret1", type: "return_", km: 10_800 },
      ],
    });
    const res = await saveReturn(returnInput);
    expect(res.ok).toBe(false);
  });

  it("rechaza si el alquiler no está activo", async () => {
    prismaMock.rental.findUnique.mockResolvedValue({ id: "r1", status: "finished", inspections: [] });
    const res = await saveReturn(returnInput);
    expect(res.ok).toBe(false);
  });

  describe("avanzar sin señal (evidencia pendiente)", () => {
    it("cierra la devolución con fotos todavía sin subir y no dispara el acta todavía", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({
        id: "r1",
        status: "active",
        inspections: [{ id: "h1", type: "handover", km: 10_500 }],
      });

      const res = await saveReturn({
        ...returnInput,
        photoKeys: [],
        pendingEvidence: [{ kind: "photo", localId: "photo-local-1" }],
      });

      expect(res).toEqual({ ok: true, inspectionId: "insp1" });
      const inspArg = tx.inspection.create.mock.calls[0][0].data;
      expect(inspArg.pendingEvidence).toEqual([{ kind: "photo", localId: "photo-local-1" }]);
      expect(tx.rental.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "finished" }) }));
      expect(after).not.toHaveBeenCalled();
    });

    it("rechaza si no hay firma subida ni pendiente", async () => {
      prismaMock.rental.findUnique.mockResolvedValue({
        id: "r1",
        status: "active",
        inspections: [{ id: "h1", type: "handover", km: 10_500 }],
      });
      const res = await saveReturn({ ...returnInput, signatureKey: undefined });
      expect(res.ok).toBe(false);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });
  });
});
