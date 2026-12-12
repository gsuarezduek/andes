import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, tx, logVehicleChangeMock, findOverlapMock } = vi.hoisted(() => {
  const tx = { rental: { update: vi.fn() } };
  return {
    tx,
    prismaMock: {
      rental: { findUnique: vi.fn() },
      vehicle: { findUnique: vi.fn() },
      $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    },
    logVehicleChangeMock: vi.fn(),
    findOverlapMock: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
// Publicación en la web de las reservas manuales (v201): se prueba aparte.
vi.mock("@/lib/rental-web-hold/server", () => ({ scheduleRentalWebHold: vi.fn(), scheduleWebHoldById: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: vi.fn(async () => ({ id: "user1", name: "Ana", role: "empleado" })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/rental-overlap", () => ({ findOverlappingRental: findOverlapMock, overlapErrorMessage: () => "choque" }));
vi.mock("@/lib/rental-vehicle-changes", () => ({ logVehicleChange: logVehicleChangeMock }));

import { updateRentalDetails } from "@/app/(app)/rentals/actions/update-details";

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ rentalId: "r1", clientName: "Juan", ...fields })) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.rental.findUnique.mockResolvedValue({
    id: "r1",
    status: "reserved",
    inspections: [],
    vehicleId: "u1",
    vehicleAutoAssigned: true,
  });
  prismaMock.vehicle.findUnique.mockResolvedValue({ id: "u2", archivedAt: null });
  findOverlapMock.mockResolvedValue(null);
});

describe("updateRentalDetails — unidad del auto (v187)", () => {
  it("corregir el teléfono sin tocar el auto no fija la unidad automática ni deja historial", async () => {
    await updateRentalDetails({}, form({ clientPhone: "261555", vehicleId: "u1" }));

    const data = tx.rental.update.mock.calls[0][0].data;
    expect(data.clientPhone).toBe("261555");
    expect(data.clientEditedAt).toBeInstanceOf(Date);
    expect("vehicleId" in data).toBe(false);
    expect("vehicleAutoAssigned" in data).toBe(false);
    expect("vehicleEditedAt" in data).toBe(false);
    expect(logVehicleChangeMock).not.toHaveBeenCalled();
  });

  it("cambiar el auto lo fija como elección del empleado y lo registra", async () => {
    await updateRentalDetails({}, form({ vehicleId: "u2" }));

    const data = tx.rental.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ vehicleId: "u2", vehicleAutoAssigned: false });
    expect(data.vehicleEditedAt).toBeInstanceOf(Date);
    expect(logVehicleChangeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        rentalId: "r1",
        fromVehicleId: "u1",
        toVehicleId: "u2",
        source: "employee",
        actor: { id: "user1", name: "Ana" },
      }),
      tx,
    );
  });

  it("sacar el auto también es una elección del empleado", async () => {
    await updateRentalDetails({}, form({ vehicleId: "" }));

    const data = tx.rental.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ vehicleId: null, vehicleAutoAssigned: false });
    expect(logVehicleChangeMock.mock.calls[0][0]).toMatchObject({ fromVehicleId: "u1", toVehicleId: null });
  });
});
