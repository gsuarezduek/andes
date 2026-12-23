"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { requestWebOrderCancel } from "@/lib/web-order-edit/server";

/**
 * Cancela una reserva que nunca se entregó (v188; abierto a empleados en
 * v280, antes solo admin). Pensado para
 * las reservas que quedaron "reservadas" con la fecha ya pasada (no-shows,
 * cargas que nunca se usaron), que hasta ahora solo se podían borrar. A
 * diferencia de eliminar, conserva la reserva, sus pagos y sus notas. Queda
 * una nota resuelta con quién la canceló y el motivo.
 *
 * El sync no la vuelve a "reservada": una orden de VikRentCar que sigue
 * confirmada en la web solo actualiza la plata de una reserva que ya no está
 * `reserved` (ver `booking-upsert.ts`).
 *
 * `alsoWeb` (v216, casilla «Cancelar también en la web», solo reservas de la
 * web): cancela la orden de VikRentCar y libera el auto en la web.
 */
export async function cancelRental(id: string, reason: string, alsoWeb = false): Promise<{ error?: string }> {
  const actor = await requireUser();

  const rental = await prisma.rental.findUnique({
    where: { id },
    include: { inspections: { select: { id: true }, take: 1 } },
  });
  if (!rental) return { error: "La reserva no existe." };
  if (rental.status !== "reserved" || rental.inspections.length > 0) {
    return { error: "Solo se puede cancelar una reserva que todavía no se entregó." };
  }

  const by = displayName(actor);
  const motive = reason.trim();
  const now = new Date();
  await prisma.$transaction([
    prisma.rental.update({ where: { id }, data: { status: "cancelled" } }),
    prisma.rentalNote.create({
      data: {
        rentalId: id,
        text: motive ? `Reserva cancelada en Andes. Motivo: ${motive}` : "Reserva cancelada en Andes.",
        createdById: actor.id,
        createdByName: by,
        // Es un registro, no un aviso pendiente: va directo al historial.
        resolvedById: actor.id,
        resolvedByName: by,
        resolvedAt: now,
      },
    }),
  ]);

  if (alsoWeb && rental.wpBookingId != null) await requestWebOrderCancel(id);
  // Reserva manual publicada en la web (v201): se libera el auto. Reserva de
  // la web con la casilla marcada (v216): se cancela su orden.
  scheduleRentalWebHold(id, by);

  revalidateTag("reports", "max");
  revalidatePath(`/rentals/${id}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  revalidatePath("/");
  return {};
}
