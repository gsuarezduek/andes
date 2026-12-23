import "server-only";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cancelWebOrder, updateWebOrder } from "@/lib/vehicle-blocks/web-client";
import type { ContractPricing } from "@/lib/contract";
import { planWebOrderEdit, type WebEditRental } from "./core";
import { isUsdPricing } from "@/lib/rental-currency";

/**
 * Lleva a la orden de VikRentCar los cambios que se hicieron en Andes a una
 * reserva de la web (v216). Se dispara desde `scheduleRentalWebHold` (mismos
 * lugares que cambian fechas, auto o estado) y se reintenta en cada sync
 * (`syncWebOrderEdits`). Nunca tira.
 */

const rentalSelect = {
  id: true,
  status: true,
  wpBookingId: true,
  startAt: true,
  endAt: true,
  datesEditedAt: true,
  vehicleEditedAt: true,
  priceEditedAt: true,
  bookingStartAt: true,
  bookingEndAt: true,
  bookingWpCarId: true,
  bookingCarIndex: true,
  bookingTotal: true,
  pricing: true,
  vehicle: { select: { ownership: true, wpCarId: true, wpCarIndex: true } },
  webEdit: { select: { id: true, cancelRequested: true, webStatus: true, webError: true } },
} satisfies Prisma.RentalSelect;

type LoadedRental = Prisma.RentalGetPayload<{ select: typeof rentalSelect }>;

function toPlanInput(r: LoadedRental): WebEditRental {
  const contract = r.pricing as ContractPricing | null;
  return {
    status: r.status,
    wpBookingId: r.wpBookingId,
    startAt: r.startAt,
    endAt: r.endAt,
    datesEditedAt: r.datesEditedAt,
    vehicleEditedAt: r.vehicleEditedAt,
    priceEditedAt: r.priceEditedAt,
    bookingStartAt: r.bookingStartAt,
    bookingEndAt: r.bookingEndAt,
    bookingWpCarId: r.bookingWpCarId,
    bookingCarIndex: r.bookingCarIndex,
    bookingTotal: r.bookingTotal != null ? Number(r.bookingTotal) : null,
    // Una reserva en dólares (v277) no le manda el total a la web (que está en pesos).
    contractTotal: typeof contract?.total === "number" && !isUsdPricing(contract) ? contract.total : null,
    vehicle: r.vehicle,
  };
}

/** Cancelación pedida y todavía no hecha. */
function cancelPending(r: LoadedRental): boolean {
  return Boolean(r.webEdit?.cancelRequested) && r.webEdit?.webStatus !== "synced";
}

function planFor(r: LoadedRental, now = new Date()) {
  return planWebOrderEdit(toPlanInput(r), cancelPending(r), now);
}

async function saveStatus(rentalId: string, data: { webStatus: "pending" | "synced" | "failed"; webError: string | null; webSyncedAt?: Date }) {
  await prisma.rentalWebEdit.upsert({ where: { rentalId }, create: { rentalId, ...data }, update: data });
}

/** Manda a la web lo que haga falta para esta reserva. */
export async function publishWebOrderEdit(rentalId: string, author: string | null): Promise<void> {
  const rental = await prisma.rental.findUnique({ where: { id: rentalId }, select: rentalSelect });
  if (!rental || rental.wpBookingId == null) return;
  const plan = planFor(rental);

  if (plan.action === "none") {
    // Ya no hay nada que mandar (por ejemplo, se volvió a lo de la web): sin error.
    if (rental.webEdit && rental.webEdit.webStatus !== "synced" && !rental.webEdit.cancelRequested) {
      await saveStatus(rentalId, { webStatus: "synced", webError: null });
    }
    return;
  }

  if (plan.action === "cancel") {
    const res = await cancelWebOrder(rental.wpBookingId, author);
    // Ya no existe en la web: no hay nada que cancelar.
    const ok = res.ok || res.kind === "gone";
    await saveStatus(
      rentalId,
      ok ? { webStatus: "synced", webError: null, webSyncedAt: new Date() } : { webStatus: "failed", webError: res.message },
    );
    return;
  }

  const res = await updateWebOrder(rental.wpBookingId, {
    startAt: plan.startAt,
    endAt: plan.endAt,
    idcar: plan.idcar,
    carindex: plan.carindex,
    total: plan.total,
    author,
  });
  if (!res.ok) {
    const message =
      res.kind === "gone" ? `La orden ya no está vigente en la web (${res.message})` : res.message;
    await saveStatus(rentalId, { webStatus: "failed", webError: message });
    return;
  }
  // La web ya tiene esto: se anota como lo que tiene la web, así el próximo
  // sync no lo ve como un cambio hecho allá (ni un cambio de total, v99).
  await prisma.$transaction([
    prisma.rental.update({
      where: { id: rentalId },
      data: {
        bookingStartAt: plan.startAt,
        bookingEndAt: plan.endAt,
        bookingWpCarId: plan.idcar,
        bookingCarIndex: plan.carindex,
        ...(plan.total != null ? { bookingTotal: plan.total } : {}),
      },
    }),
    prisma.rentalWebEdit.upsert({
      where: { rentalId },
      create: { rentalId, webStatus: "synced", webSyncedAt: new Date() },
      update: { webStatus: "synced", webError: null, webSyncedAt: new Date() },
    }),
  ]);
}

/** Después de responder: el empleado no espera a la web. */
export function scheduleWebOrderEdit(rentalId: string, author: string | null): void {
  after(async () => {
    try {
      await publishWebOrderEdit(rentalId, author);
    } catch (e) {
      console.error("web order edit failed", rentalId, e);
    }
  });
}

/** «Cancelar también en la web» (al cancelar en Andes). */
export async function requestWebOrderCancel(rentalId: string): Promise<void> {
  await prisma.rentalWebEdit.upsert({
    where: { rentalId },
    create: { rentalId, cancelRequested: true, webStatus: "pending" },
    update: { cancelRequested: true, webStatus: "pending", webError: null },
  });
}

/** Botón «Reintentar ahora». */
export async function retryWebOrderEdit(rentalId: string, author: string | null): Promise<void> {
  await publishWebOrderEdit(rentalId, author);
}

/**
 * Reintento en cada sync: reservas de la web con fechas o auto cambiados en
 * Andes que la web todavía no tiene, y cancelaciones pedidas sin hacer.
 * Calcula en memoria y llama a la web solo donde hace falta.
 */
export async function syncWebOrderEdits(limit = 40): Promise<{ tried: number; failed: number }> {
  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const candidates = await prisma.rental.findMany({
    where: {
      wpBookingId: { not: null },
      OR: [
        {
          status: { in: ["reserved", "active"] },
          endAt: { gt: since },
          OR: [{ datesEditedAt: { not: null } }, { vehicleEditedAt: { not: null } }, { priceEditedAt: { not: null } }],
        },
        { status: "cancelled", webEdit: { cancelRequested: true, webStatus: { not: "synced" } } },
      ],
    },
    select: rentalSelect,
    orderBy: { startAt: "asc" },
  });
  const due = candidates.filter((r) => planFor(r, now).action !== "none").slice(0, limit);
  let failed = 0;
  for (const r of due) {
    await publishWebOrderEdit(r.id, null);
    const saved = await prisma.rentalWebEdit.findUnique({ where: { rentalId: r.id }, select: { webStatus: true } });
    if (saved?.webStatus === "failed") failed++;
  }
  return { tried: due.length, failed };
}
