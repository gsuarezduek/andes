"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { scheduleWebHoldById } from "@/lib/rental-web-hold/server";

/**
 * Elimina una reserva (solo admin). Pensado para reservas huérfanas: órdenes que
 * se **borraron** en VikRentCar (no canceladas) y quedaron acá como "reservado",
 * o cargas manuales erróneas. **Guarda de evidencia:** no se puede eliminar una
 * reserva que ya tiene una inspección (entrega/acta firmada es inmutable) — esas
 * se conservan siempre. Borra en cascada los documentos y pedidos de firma
 * (que solo existen si hubo un intento de entrega), las notas del equipo y
 * los permisos (ver `Permit`) — todas con FK obligatoria a la reserva, sin
 * borrarlas la base rechaza el borrado — dentro de una transacción.
 */
export async function deleteRental(id: string): Promise<void> {
  const admin = await requireAdmin();

  const rental = await prisma.rental.findUnique({
    where: { id },
    include: { inspections: { select: { id: true }, take: 1 }, webHold: { select: { id: true } } },
  });
  if (!rental) redirect("/rentals");
  if (rental.inspections.length > 0) {
    throw new Error(
      "No se puede eliminar: la reserva ya tiene una entrega/acta registrada (evidencia inmutable).",
    );
  }

  await prisma.$transaction([
    prisma.rentalNote.deleteMany({ where: { rentalId: id } }),
    prisma.rentalVehicleChange.deleteMany({ where: { rentalId: id } }),
    prisma.rentalPriceEdit.deleteMany({ where: { rentalId: id } }),
    prisma.rentalWebEdit.deleteMany({ where: { rentalId: id } }),
    prisma.signatureRequest.deleteMany({ where: { rentalId: id } }),
    prisma.rentalDocument.deleteMany({ where: { rentalId: id } }),
    prisma.rentalVerification.deleteMany({ where: { rentalId: id } }),
    prisma.permitEdit.deleteMany({ where: { permit: { rentalId: id } } }),
    prisma.permit.deleteMany({ where: { rentalId: id } }),
    prisma.rental.delete({ where: { id } }),
  ]);
  // Reserva manual publicada en la web (v201): la publicación sobrevive al
  // borrado (sin reserva) y libera el auto en la web.
  scheduleWebHoldById(rental.webHold?.id, displayName(admin));

  revalidatePath("/rentals");
  redirect("/rentals");
}
