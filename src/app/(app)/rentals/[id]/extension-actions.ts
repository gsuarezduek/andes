"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { addToContractTotal, type ContractPricing } from "@/lib/contract";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { extendedContract, extensionExtraDays } from "@/lib/rental-extension";
import { findOverlappingRental, overlapWarning } from "@/lib/rental-overlap";
import { USD_RENTAL_BLOCKED, isUsdPricing } from "@/lib/rental-currency";

const extendSchema = z.object({
  newEndAt: z.string().min(1, "La fecha de devolución es obligatoria"),
  amount: z.number().min(0, "El importe no puede ser negativo"),
  note: z.string().optional(),
  /** Clave del choque que el empleado ya vio y aceptó (auto + nueva devolución). */
  confirmOverlapFor: z.string().optional(),
});

export type ExtendRentalResult = {
  error?: string;
  /** El auto está ocupado en los días que se suman: se puede extender igual reenviando esta clave. */
  overlap?: { message: string; key: string };
};

const num = (v: { toString(): string } | null) => (v != null ? Number(v) : null);

/**
 * Registra la extensión de un alquiler: el cliente pide más días, con el auto
 * entregado (típico al momento de devolver) o antes de entregarlo (v243: avisa
 * al retirar). A diferencia de "Modificar hora/lugar"
 * (`updateRentalSchedule`, sin cargo, solo corrige el dato), esto suma el
 * cargo al contrato de una — el saldo/semáforo de pago lo reflejan de
 * inmediato, sin depender de una nota que se puede olvidar.
 * Disponible para cualquier origen: si la reserva viene de VikRentCar, a
 * partir de acá el sync deja de pisar la fecha de devolución (`datesEditedAt`,
 * mismo patrón que `clientEditedAt`).
 *
 * Si el auto está ocupado en los días que se suman (otra reserva, un bloqueo o
 * una pre-reserva del bot), avisa y deja seguir: decisión del dueño (v243).
 */
export async function extendRental(rentalId: string, input: unknown): Promise<ExtendRentalResult> {
  const user = await requireUser();
  const parsed = extendSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { amount, note, confirmOverlapFor } = parsed.data;

  const rental = await prisma.rental.findUnique({ where: { id: rentalId } });
  if (!rental) return { error: "El alquiler no existe." };
  if (rental.status !== "active" && rental.status !== "reserved") {
    return { error: "Solo se puede extender una reserva confirmada o un alquiler en curso." };
  }
  if (isUsdPricing(rental.pricing)) return { error: USD_RENTAL_BLOCKED };

  const newEndAt = mendozaWallTimeToUtc(parsed.data.newEndAt);
  if (newEndAt <= rental.endAt) {
    return { error: "La nueva fecha de devolución tiene que ser posterior a la actual." };
  }

  const pricing = (rental.pricing ?? {}) as ContractPricing;
  const booking = {
    total: num(rental.bookingTotal),
    pricePerDay: num(rental.bookingPricePerDay),
    days: rental.bookingDays,
  };
  // Sin total de base: con el auto entregado se mantiene lo de siempre (el
  // cargo pasa a ser el total); antes de entregar, mejor no inventar uno.
  const nextPricing =
    extendedContract(pricing, booking, amount) ??
    (rental.status === "active" ? addToContractTotal(pricing, amount) : null);
  if (!nextPricing) {
    return {
      error:
        "Esta reserva todavía no tiene precio. Cargalo en «Editar precio y extras», o cambiá solo la fecha en «Modificar hora/lugar».",
    };
  }

  // Auto ocupado en los días que se suman: aviso, con opción de seguir.
  if (rental.vehicleId) {
    const key = `${rental.vehicleId}|${newEndAt.toISOString()}`;
    if (confirmOverlapFor !== key) {
      const clash = await findOverlappingRental(rental.vehicleId, rental.endAt, newEndAt, rental.id);
      if (clash) {
        const after =
          rental.status === "reserved"
            ? " Si extendés igual, en la entrega vas a tener que elegir otro auto, o mover la otra reserva."
            : " Si extendés igual, acordate de mover la otra reserva a otro auto.";
        return { overlap: { message: overlapWarning(clash) + after, key } };
      }
    }
  }

  const extraDays = extensionExtraDays(rental.endAt, newEndAt);
  const name = displayName(user);

  await prisma.$transaction(async (tx) => {
    await tx.rental.update({
      where: { id: rentalId },
      data: { endAt: newEndAt, datesEditedAt: new Date(), pricing: nextPricing },
    });
    await tx.rentalExtension.create({
      data: {
        rentalId,
        previousEndAt: rental.endAt,
        newEndAt,
        extraDays,
        amount,
        note: note?.trim() || null,
        createdById: user.id,
        createdByName: name,
      },
    });
    await autoUnverifyRental(tx, rentalId, "Se extendió el alquiler.");
  });
  // Reserva manual publicada en la web (v201): la orden toma la devolución nueva.
  scheduleRentalWebHold(rentalId, name);

  revalidatePath(`/rentals/${rentalId}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  return {};
}

const completeChargeSchema = z.object({
  amount: z.number().positive("El importe tiene que ser mayor a cero."),
  note: z.string().optional(),
});

/**
 * Completa el cobro de una extensión que el sync detectó sola (el cliente ya
 * extendió en VikRentCar, y trajimos la fecha nueva pero sin cargo — ver
 * `booking-upsert.ts`). A diferencia de `extendRental`, acá la fecha ya está
 * puesta: solo falta decir cuánto se cobra.
 */
export async function completeExtensionCharge(extensionId: string, input: unknown): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = completeChargeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { amount, note } = parsed.data;

  const extension = await prisma.rentalExtension.findUnique({
    where: { id: extensionId },
    include: { rental: true },
  });
  if (!extension) return { error: "La extensión no existe." };
  if (extension.amount != null) return { error: "Esta extensión ya tiene un cobro cargado." };
  if (isUsdPricing(extension.rental.pricing)) return { error: USD_RENTAL_BLOCKED };

  const nextPricing = addToContractTotal((extension.rental.pricing ?? {}) as ContractPricing, amount);

  await prisma.$transaction(async (tx) => {
    await tx.rental.update({ where: { id: extension.rentalId }, data: { pricing: nextPricing } });
    await tx.rentalExtension.update({
      where: { id: extensionId },
      data: { amount, note: note?.trim() || null, createdById: user.id, createdByName: displayName(user) },
    });
    await autoUnverifyRental(tx, extension.rentalId, "Se cargó el cobro de una extensión.");
  });

  revalidatePath(`/rentals/${extension.rentalId}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  return {};
}
