"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { enableRentalWebHold, retryRentalWebHold } from "@/lib/rental-web-hold/server";
import { retryWebOrderEdit } from "@/lib/web-order-edit/server";

/**
 * Reserva manual en la web (v201): publicar una reserva cargada antes de esta
 * versión, o reintentar ya mismo en vez de esperar al próximo sync.
 */
export async function publishRentalOnWebAction(rentalId: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const res = await enableRentalWebHold(rentalId, displayName(user));
  revalidatePath(`/rentals/${rentalId}`);
  return res;
}

export async function retryRentalWebHoldAction(rentalId: string): Promise<{ error?: string }> {
  const user = await requireUser();
  await retryRentalWebHold(rentalId, displayName(user));
  revalidatePath(`/rentals/${rentalId}`);
  return {};
}

/** Reserva de la web (v216): volver a mandar ya mismo el cambio o la cancelación a VikRentCar. */
export async function retryWebOrderEditAction(rentalId: string): Promise<{ error?: string }> {
  const user = await requireUser();
  await retryWebOrderEdit(rentalId, displayName(user));
  revalidatePath(`/rentals/${rentalId}`);
  return {};
}
