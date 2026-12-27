import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatDateTimeInput } from "@/lib/datetime";

const { prismaMock, tx, holdMock } = vi.hoisted(() => {
  const tx = { rental: { update: vi.fn() }, rentalNote: { create: vi.fn() } };
  return {
    tx,
    holdMock: vi.fn(),
    prismaMock: {
      rental: { findUnique: vi.fn(), findFirst: vi.fn() },
      $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: vi.fn(async () => ({ id: "u1", name: "Ana" })) }));
vi.mock("@/lib/rental-web-hold/server", () => ({ scheduleRentalWebHold: holdMock }));
vi.mock("@/lib/rental-verification-server", () => ({ autoUnverifyRental: vi.fn() }));
vi.mock("@/lib/rental-price-edit-server", () => ({
  canEditRentalPrice: () => false,
  preparePriceEdit: vi.fn(),
  savePriceEdit: vi.fn(),
}));
vi.mock("@/lib/rental-overlap", () => ({ findOverlappingRental: vi.fn(async () => null), overlapErrorMessage: () => "choque" }));

import { updateRentalSchedule } from "@/app/(app)/rentals/actions/update-schedule";

const hour = 3_600_000;
const base = Math.floor(Date.now() / 60_000) * 60_000;
const startAt = new Date(base - hour);
const endAt = new Date(base + 72 * hour);
const rental = {
  id: "r1",
  status: "active",
  origin: "vikrentcar",
  vehicleId: "v1",
  vehicle: { ownership: "own", isTruck: false },
  startAt,
  endAt,
  bookingPickupPlace: "Oficina",
  bookingReturnPlace: "Oficina",
};
const form = (start: Date, end: Date) => {
  const f = new FormData();
  f.set("rentalId", "r1");
  f.set("startAt", formatDateTimeInput(start));
  f.set("endAt", formatDateTimeInput(end));
  f.set("pickupPlace", "Oficina");
  f.set("returnPlace", "Oficina");
  return f;
};

describe("updateRentalSchedule con el auto entregado (v293)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.rental.findUnique.mockResolvedValue(rental);
  });

  it("corrige el retiro y deja la anterior en una nota, sin marcar las fechas como editadas", async () => {
    const real = new Date(startAt.getTime() - 2 * hour);
    expect(await updateRentalSchedule({}, form(real, endAt))).toEqual({ ok: true });
    const data = tx.rental.update.mock.calls[0][0].data;
    expect(data.startAt).toEqual(real);
    expect(data).not.toHaveProperty("datesEditedAt");
    expect(tx.rentalNote.create.mock.calls[0][0].data.text).toContain("figuraba");
  });

  it("no acepta un retiro futuro", async () => {
    const res = await updateRentalSchedule({}, form(new Date(base + 2 * hour), endAt));
    expect(res.error).toMatch(/futura/);
    expect(tx.rental.update).not.toHaveBeenCalled();
  });

  it("con un retiro pactado todavía futuro, cambiar solo la devolución sigue funcionando", async () => {
    const agreed = new Date(base + 2 * hour);
    prismaMock.rental.findUnique.mockResolvedValue({ ...rental, startAt: agreed });
    expect(await updateRentalSchedule({}, form(agreed, new Date(endAt.getTime() + hour)))).toEqual({ ok: true });
    expect(tx.rental.update.mock.calls[0][0].data.datesEditedAt).toBeInstanceOf(Date);
    expect(tx.rentalNote.create).not.toHaveBeenCalled();
  });
});
