"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { findOverlappingRental, overlapErrorMessage } from "@/lib/rental-overlap";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { isManualThirdPartyRental } from "@/lib/rental-flags";
import { pickupCorrectionNote, pickupTimeIssue } from "@/lib/pickup-time";
import { scheduleSchema, zodFieldErrors, type FormState } from "./schemas";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { canEditRentalPrice, preparePriceEdit, savePriceEdit } from "@/lib/rental-price-edit-server";

/**
 * Corrige a mano la hora y el lugar de retiro/devolución de un alquiler —
 * tanto para reservas manuales como de VikRentCar (pedido del dueño: no
 * depender de ir a cambiarlo en la web). A partir de esta edición, el sync
 * deja de pisar lo tocado (`datesEditedAt`/`placesEditedAt`, mismo patrón que
 * `clientEditedAt`) para esta reserva — ver `booking-upsert.ts`.
 *
 * Retiro y devolución se pueden tocar en `reserved` y en `active`. Con el auto
 * entregado, el retiro es la hora real en que salió (v293): no puede ser
 * futura, y la anterior queda anotada en las notas de la reserva. Esto es una
 * corrección de dato, sin cargo — para una extensión con cobro está `extendRental`.
 *
 * En un alquiler manual de un auto de tercero (que no pasa por VikRentCar) el
 * mismo form también corrige el método de pago y el idioma: el form los manda
 * solo en ese caso, y acá se ignoran en cualquier otro (en las reservas de la
 * web los trae el sync). Ídem el precio y los extras (v229, mismo cálculo que
 * «Editar precio y extras», con los días de las fechas nuevas).
 */
export async function updateRentalSchedule(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();

  const parsed = scheduleSchema.safeParse({
    rentalId: formData.get("rentalId"),
    startAt: formData.get("startAt"),
    pickupPlace: formData.get("pickupPlace"),
    endAt: formData.get("endAt"),
    returnPlace: formData.get("returnPlace"),
    bookingPaymentMethod: formData.get("bookingPaymentMethod") ?? undefined,
    language: formData.get("language") ?? undefined,
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Datos inválidos",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }

  const rental = await prisma.rental.findUnique({
    where: { id: parsed.data.rentalId },
    include: { vehicle: { select: { ownership: true, isTruck: true } } },
  });
  if (!rental) return { error: "El alquiler no existe." };
  if (rental.status !== "reserved" && rental.status !== "active") {
    return { error: "No se puede modificar un alquiler finalizado o cancelado." };
  }

  const delivered = rental.status === "active";
  const nextStartAt = parsed.data.startAt ? mendozaWallTimeToUtc(parsed.data.startAt) : rental.startAt;
  const nextEndAt = mendozaWallTimeToUtc(parsed.data.endAt);
  if (nextEndAt <= nextStartAt) {
    return { error: "La devolución debe ser posterior al retiro." };
  }

  const startChanged = nextStartAt.getTime() !== rental.startAt.getTime();
  const endChanged = nextEndAt.getTime() !== rental.endAt.getTime();
  const datesChanged = startChanged || endChanged;
  if (delivered && startChanged) {
    const issue = pickupTimeIssue(nextStartAt, rental.startAt, nextEndAt, new Date());
    if (issue) return { error: issue };
  }
  // Con el auto entregado, corregir solo el retiro no marca `datesEditedAt`: el
  // sync ya no lo toca, y marcarlo haría que deje de traer las extensiones
  // cargadas en VikRentCar (v293).
  const marksDates = delivered ? endChanged : datesChanged;

  if (rental.vehicleId && datesChanged) {
    // Choque de fechas: las fechas son editables en el mismo form, así que la
    // confirmación se ata a auto+fechas puntuales (mismo criterio que create.ts).
    const overlapKey = `${rental.vehicleId}|${nextStartAt.toISOString()}|${nextEndAt.toISOString()}`;
    const alreadyConfirmed = formData.get("confirmOverlapFor") === overlapKey;
    if (!alreadyConfirmed) {
      const clash = await findOverlappingRental(rental.vehicleId, nextStartAt, nextEndAt, rental.id);
      if (clash) {
        return {
          error: overlapErrorMessage(clash),
          overlapConfirm: true,
          overlapKey,
        };
      }
    }
  }

  // El form siempre manda el lugar (vacío = sin lugar); si no vino, no se toca.
  const nextPickupPlace = formData.has("pickupPlace") ? (parsed.data.pickupPlace ?? null) : rental.bookingPickupPlace;
  const nextReturnPlace = parsed.data.returnPlace ?? null;
  const placesChanged =
    nextPickupPlace !== (rental.bookingPickupPlace ?? null) || nextReturnPlace !== (rental.bookingReturnPlace ?? null);

  const editsBookingInfo = isManualThirdPartyRental(rental);
  const bookingInfoData = editsBookingInfo
    ? {
        bookingPaymentMethod: parsed.data.bookingPaymentMethod ?? null,
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
      }
    : {};

  const price =
    editsBookingInfo && formData.has("rentAmount") && canEditRentalPrice(rental.status)
      ? await preparePriceEdit(rental, formData, quoteBillableDays(nextStartAt, nextEndAt))
      : null;
  if (price && "error" in price) return { error: price.error, fieldErrors: { [price.field]: price.error } };
  const priceEdit = price && "data" in price ? price : null;

  await prisma.$transaction(async (tx) => {
    await tx.rental.update({
      where: { id: rental.id },
      data: {
        startAt: nextStartAt,
        bookingPickupPlace: nextPickupPlace,
        endAt: nextEndAt,
        bookingReturnPlace: nextReturnPlace,
        ...bookingInfoData,
        ...(marksDates ? { datesEditedAt: new Date() } : {}),
        ...(placesChanged ? { placesEditedAt: new Date() } : {}),
      },
    });
    if (delivered && startChanged) {
      const name = displayName(user);
      await tx.rentalNote.create({
        data: {
          rentalId: rental.id,
          text: pickupCorrectionNote(rental.startAt, nextStartAt),
          createdById: user.id,
          createdByName: name,
          resolvedById: user.id,
          resolvedByName: name,
          resolvedAt: new Date(),
        },
      });
    }
    if (datesChanged || placesChanged) {
      await autoUnverifyRental(tx, rental.id, "Se corrigió el horario/lugar de retiro o devolución.");
    }
    if (priceEdit) await savePriceEdit(tx, rental, priceEdit, { id: user.id, name: displayName(user) });
  });

  // Reserva manual publicada en la web (v201): la orden toma las fechas nuevas.
  if (datesChanged || priceEdit) scheduleRentalWebHold(rental.id, displayName(user));
  if (priceEdit) revalidateTag("reports", "max");

  revalidatePath(`/rentals/${rental.id}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  return { ok: true };
}
