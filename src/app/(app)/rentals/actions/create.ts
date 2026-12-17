"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { setConversationRental } from "@/lib/whatsapp/conversations";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { findOverlappingRental, overlapErrorMessage } from "@/lib/rental-overlap";
import { rentalSchema, zodFieldErrors, type FormState } from "./schemas";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { dayRentFor, parseExtraChoices, resolveExtras } from "@/lib/rental-price";
import { getWebExtras } from "@/lib/rental-price-catalog";
import type { Prisma } from "@prisma/client";
import type { ContractPricing } from "@/lib/contract";
import { agreedDiscountFor, discountInputFromForm } from "@/lib/agreed-discount";

export async function createRental(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();

  const parsed = rentalSchema.safeParse({
    clientName: formData.get("clientName"),
    clientEmail: formData.get("clientEmail"),
    clientPhone: formData.get("clientPhone"),
    clientDocNumber: formData.get("clientDocNumber"),
    clientAddress: formData.get("clientAddress"),
    vehicleId: formData.get("vehicleId"),
    startAt: formData.get("startAt"),
    endAt: formData.get("endAt"),
    pickupPlace: formData.get("pickupPlace"),
    returnPlace: formData.get("returnPlace"),
    language: formData.get("language"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Datos inválidos",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }

  const startAt = mendozaWallTimeToUtc(parsed.data.startAt);
  const endAt = mendozaWallTimeToUtc(parsed.data.endAt);
  if (endAt <= startAt) {
    return { error: "La devolución debe ser posterior al retiro." };
  }

  // Validar que el vehículo exista si se asignó. Mismo criterio que
  // updateRentalDetails: el rechazo va también en `fieldErrors.vehicleId`
  // para resaltar el <select> en vez de solo mostrar el cartel genérico.
  let thirdParty = false;
  if (parsed.data.vehicleId) {
    const exists = await prisma.vehicle.findUnique({
      where: { id: parsed.data.vehicleId },
      select: { id: true, ownership: true },
    });
    if (!exists) {
      const msg = "El vehículo seleccionado no existe.";
      return { error: msg, fieldErrors: { vehicleId: msg } };
    }
    thirdParty = exists.ownership === "third_party";

    // Un auto de tercero no pasa por VikRentCar: nadie más carga dónde se
    // retira y se devuelve, así que es obligatorio acá.
    if (thirdParty && (!parsed.data.pickupPlace || !parsed.data.returnPlace)) {
      const fieldErrors: Partial<Record<string, string>> = {};
      if (!parsed.data.pickupPlace) fieldErrors.pickupPlace = "Elegí el lugar de retiro.";
      if (!parsed.data.returnPlace) fieldErrors.returnPlace = "Elegí el lugar de devolución.";
      return { error: "Falta el lugar de retiro o de devolución.", fieldErrors };
    }

    // Choque de fechas: no es un bloqueo duro (ver mismo criterio en
    // updateRentalDetails). Acá además las fechas son editables en el mismo
    // form, así que la confirmación se ata a auto+fechas puntuales — si
    // cambia cualquiera de las tres, la vieja confirmación no aplica y se
    // vuelve a validar.
    const overlapKey = `${parsed.data.vehicleId}|${startAt.toISOString()}|${endAt.toISOString()}`;
    const alreadyConfirmed = formData.get("confirmOverlapFor") === overlapKey;
    if (!alreadyConfirmed) {
      const clash = await findOverlappingRental(parsed.data.vehicleId, startAt, endAt);
      if (clash) {
        const msg = overlapErrorMessage(clash);
        return {
          error: msg,
          fieldErrors: { vehicleId: msg },
          overlapConfirm: true,
          attemptedVehicleId: parsed.data.vehicleId,
          overlapKey,
        };
      }
    }
  }

  // Precio (v206): se guarda como el de una orden de la web (`booking_*`), así
  // la entrega lo precarga igual. El total = alquiler + traslado + extras.
  const price = await bookingPriceFromForm(formData, startAt, endAt, thirdParty);
  if ("error" in price) return { error: price.error, fieldErrors: { [price.field]: price.error } };

  const conversationId = String(formData.get("conversationId") ?? "");
  const teamNote = String(formData.get("teamNote") ?? "").trim();
  const rental = await prisma.rental.create({
    data: {
      clientName: parsed.data.clientName,
      clientEmail: parsed.data.clientEmail ?? null,
      clientPhone: parsed.data.clientPhone ?? null,
      clientDocNumber: parsed.data.clientDocNumber ?? null,
      clientAddress: parsed.data.clientAddress ?? null,
      vehicleId: parsed.data.vehicleId ?? null,
      // El auto lo eligió el empleado: si la reserva después se fusiona con una
      // orden de la web, el sync no lo cambia (v187).
      vehicleEditedAt: parsed.data.vehicleId ? new Date() : null,
      startAt,
      endAt,
      // Los lugares solo se piden en autos de terceros; en los propios los
      // trae VikRentCar (o se corrigen después desde el detalle).
      // En los propios, los de la web que eligió en «Precio» (v206).
      bookingPickupPlace: thirdParty ? parsed.data.pickupPlace ?? null : price.pickupPlace,
      bookingReturnPlace: thirdParty ? parsed.data.returnPlace ?? null : price.returnPlace,
      ...price.data,
      language: parsed.data.language,
      origin: "manual",
      status: "reserved",
      // Se publica en la web (v201): andes-sync ocupa el auto en VikRentCar
      // para que la web no lo venda, sin cargarla también allá.
      webHold: { create: {} },
      ...(teamNote
        ? { teamNotes: { create: { text: teamNote, createdById: user.id, createdByName: displayName(user) } } }
        : {}),
    },
  });

  // Alta desde un chat: se vincula (y cierra la consulta como ganada). Si falla,
  // la reserva ya está creada: no se le muestra un error al empleado.
  if (conversationId) {
    await setConversationRental(conversationId, rental.id).catch((err) => console.error("link rental to chat failed", err));
    revalidatePath("/whatsapp", "layout");
  }

  // «Pasar a reserva» (v230): el presupuesto queda reservado (deja de
  // dibujarse en el Calendario). Solo si nadie lo reservó antes.
  const quoteId = String(formData.get("quoteId") ?? "");
  if (quoteId) {
    await prisma.rentalQuote
      .updateMany({ where: { id: quoteId, bookedRentalId: null }, data: { bookedRentalId: rental.id, bookedAt: new Date() } })
      .catch((err) => console.error("mark quote as booked failed", err));
    revalidatePath("/calendar");
  }

  scheduleRentalWebHold(rental.id, displayName(user));

  revalidatePath("/rentals");
  redirect(`/rentals/${rental.id}`);
}

type BookingPrice =
  | {
      pickupPlace: string | null;
      returnPlace: string | null;
      data: {
        bookingDays?: number;
        bookingPricePerDay?: number;
        bookingTotal?: number;
        bookingAccessories?: string | null;
        bookingAccessoriesAmount?: number | null;
        bookingInsuranceUpgrade?: boolean;
        bookingKmPacks?: number | null;
        bookingKmPackPrice?: number | null;
        /** Solo con descuento acordado (v248): contrato con el total neto y el descuento. */
        pricing?: Prisma.InputJsonValue;
      };
    }
  | { error: string; field: string };

/** Lee la sección «Precio» del alta. Sin alquiler, traslado ni extras, no guarda precio. */
async function bookingPriceFromForm(
  formData: FormData,
  startAt: Date,
  endAt: Date,
  thirdParty: boolean,
): Promise<BookingPrice> {
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  const money = (key: string): number | null | "invalid" => {
    const raw = text(key);
    if (!raw) return null;
    const n = parseAmount(raw);
    return n == null || n < 0 ? "invalid" : n;
  };
  const rent = money("rentAmount");
  if (rent === "invalid") return { error: "Revisá el precio del alquiler.", field: "rentAmount" };
  const fee = thirdParty ? null : money("deliveryFee");
  if (fee === "invalid") return { error: "Revisá el costo del traslado.", field: "deliveryFee" };

  const days = quoteBillableDays(startAt, endAt);
  const choices = parseExtraChoices(formData.get("extras"));
  const extras = choices.length > 0 ? resolveExtras(choices, await getWebExtras(), days, dayRentFor(rent, days)) : null;
  const pickupPlace = thirdParty ? null : text("pickupPlaceName") || null;
  const returnPlace = thirdParty ? null : text("returnPlaceName") || null;

  const subtotal = Math.round((rent ?? 0) + (fee ?? 0) + (extras?.total ?? 0));
  // Descuento acordado (v248): sobre alquiler + traslado + extras.
  const discountInput = discountInputFromForm(formData, parseAmount);
  if (discountInput === "invalid") return { error: "Revisá el descuento.", field: "discountValue" };
  const discount = agreedDiscountFor(subtotal, discountInput);
  const total = Math.round(subtotal - (discount?.amount ?? 0));
  if (subtotal <= 0 && !extras?.insuranceUpgrade) return { pickupPlace, returnPlace, data: {} };
  return {
    pickupPlace,
    returnPlace,
    data: {
      bookingDays: days,
      ...(rent != null && rent > 0 ? { bookingPricePerDay: Math.round((rent / days) * 100) / 100 } : {}),
      bookingTotal: total,
      bookingAccessories: extras?.accessoriesDesc ?? null,
      bookingAccessoriesAmount: extras?.accessoriesAmount ?? null,
      bookingInsuranceUpgrade: extras?.insuranceUpgrade ?? false,
      bookingKmPacks: extras?.kmPacks ?? null,
      bookingKmPackPrice: extras?.kmPackPrice ?? null,
      // Con descuento, el total va también al contrato (como «Editar precio»,
      // v229): el sync nunca lo pisa y el descuento queda para el comprobante.
      ...(discount
        ? { pricing: { total, discount } satisfies Pick<ContractPricing, "total" | "discount"> }
        : {}),
    },
  };
}
