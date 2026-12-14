"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { canEditRentalPrice, preparePriceEdit, savePriceEdit } from "@/lib/rental-price-edit-server";
import type { FormState } from "./schemas";

/**
 * «Editar precio y extras» (v229): alquiler, extras de la web y «Traslado y
 * otros» de una reserva ya creada, de cualquier origen, antes o después de la
 * entrega. Va al contrato (`pricing`, ver `src/lib/rental-price-edit.ts`); en
 * una reserva de la web, `scheduleRentalWebHold` le manda el total nuevo a la
 * orden de VikRentCar (v216).
 */
export async function updateRentalPrice(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const rentalId = String(formData.get("rentalId") ?? "");
  const rental = await prisma.rental.findUnique({
    where: { id: rentalId },
    include: { vehicle: { select: { isTruck: true } } },
  });
  if (!rental) return { error: "La reserva no existe." };
  if (!canEditRentalPrice(rental.status)) {
    return { error: "El precio solo se edita en una reserva confirmada o con el auto entregado." };
  }

  const prepared = await preparePriceEdit(rental, formData, quoteBillableDays(rental.startAt, rental.endAt));
  if ("error" in prepared) return { error: prepared.error, fieldErrors: { [prepared.field]: prepared.error } };
  if ("unchanged" in prepared) return { ok: true };

  const name = displayName(user);
  await prisma.$transaction((tx) => savePriceEdit(tx, rental, prepared, { id: user.id, name }));
  // Reserva de la web: la orden toma el total de Andes (v216, `planWebOrderEdit`).
  scheduleRentalWebHold(rental.id, name);

  revalidateTag("reports", "max");
  revalidatePath(`/rentals/${rental.id}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  return { ok: true };
}
