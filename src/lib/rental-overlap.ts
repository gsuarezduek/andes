import "server-only";
import { prisma } from "@/lib/prisma";
import { formatDateTime, formatTime } from "@/lib/datetime";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { activeHoldWhere } from "@/lib/booking-links/web";

const CLASH_VEHICLE_SELECT = { select: { name: true, brand: true, model: true, plate: true } } as const;

/**
 * Busca una reserva/alquiler vigente (reserved/active/out_of_service — no
 * cancelado ni finalizado) del mismo vehículo cuyas fechas se solapen con
 * [startAt, endAt). `out_of_service` cuenta: un auto en el taller no se puede
 * asignar a otra reserva superpuesta. Excluye `excludeRentalId` (la propia
 * reserva, al reasignar su vehículo).
 *
 * También cuenta una pre-reserva vigente de un link de reserva del bot (v172):
 * mientras el cliente puede pagar en la web, el auto no se alquila en el
 * mostrador. Se libera sola al vencer, o a mano desde el calendario. La
 * entrega (`ignoreHolds`) no la mira: esa reserva ya existe y frenar al
 * empleado en el aeropuerto por un link pendiente sería peor.
 */
export async function findOverlappingRental(
  vehicleId: string,
  startAt: Date,
  endAt: Date,
  excludeRentalId?: string,
  options: { ignoreHolds?: boolean } = {},
): Promise<OverlapClash | null> {
  const rental = await prisma.rental.findFirst({
    where: {
      vehicleId,
      status: { in: ["reserved", "active", "out_of_service"] },
      startAt: { lt: endAt },
      endAt: { gt: startAt },
      ...(excludeRentalId ? { id: { not: excludeRentalId } } : {}),
    },
    select: {
      clientName: true,
      startAt: true,
      endAt: true,
      vehicle: CLASH_VEHICLE_SELECT,
    },
  });
  if (rental || options.ignoreHolds) return rental;
  const hold = await prisma.rentalQuote.findFirst({
    where: { vehicleId, startAt: { lt: endAt }, endAt: { gt: startAt }, ...activeHoldWhere(new Date()) },
    select: {
      clientName: true,
      startAt: true,
      endAt: true,
      holdUntil: true,
      conversation: { select: { phoneE164: true, customer: { select: { name: true } } } },
      vehicle: CLASH_VEHICLE_SELECT,
    },
  });
  if (!hold) return null;
  return {
    clientName: hold.clientName?.trim() || hold.conversation?.customer?.name?.trim() || hold.conversation?.phoneE164 || "un cliente",
    startAt: hold.startAt,
    endAt: hold.endAt,
    vehicle: hold.vehicle,
    holdUntil: hold.holdUntil,
  };
}

export type OverlapClash = {
  clientName: string;
  startAt: Date;
  endAt: Date;
  vehicle?: { name: string | null; brand: string; model: string; plate: string } | null;
  /** Solo si choca con una pre-reserva de un link del bot: hasta cuándo bloquea. */
  holdUntil?: Date | null;
};

/**
 * Nombra el auto que chocó: si la pantalla muestra una unidad y se valida
 * otra (ver v160, borrador del wizard con un vehículo viejo), el mensaje
 * tiene que dejarlo a la vista.
 */
export function overlapErrorMessage(clash: OverlapClash) {
  const which = clash.vehicle ? ` (${vehicleLabelWithPlate(clash.vehicle)})` : "";
  if (clash.holdUntil) {
    return `Ese vehículo${which} tiene una pre-reserva pendiente de pago (link de reserva del bot a ${clash.clientName}) entre el ${formatDateTime(clash.startAt)} y el ${formatDateTime(clash.endAt)}, hasta las ${formatTime(clash.holdUntil)}. Elegí otro vehículo, o liberala desde el calendario si el cliente ya no la va a usar.`;
  }
  return `Ese vehículo${which} ya tiene una reserva de ${clash.clientName} entre el ${formatDateTime(clash.startAt)} y el ${formatDateTime(clash.endAt)}. Elegí otro vehículo o ajustá las fechas.`;
}
