/**
 * Cambios de una reserva de la web que Andes manda a su orden de VikRentCar
 * (v216). Puro: compara la reserva con lo que tiene la web (`booking*`, lo
 * escribe el sync en cada corrida) y decide qué mandar.
 *
 * Decisiones del dueño:
 * - Fechas: si se cambiaron en Andes (`datesEditedAt`: horario, extensión).
 * - Auto: solo si lo eligió un empleado (`vehicleEditedAt`); las unidades que
 *   Andes asigna solo no se escriben en la web.
 * - Total: el de Andes (contrato si hay; si no, el de la web, que no cambia),
 *   junto con un cambio de fechas o de auto. Solo, sin otro cambio, cuando el
 *   precio se editó en Andes (`priceEditedAt`, «Editar precio y extras», v229).
 * - Cancelar: solo si al cancelar se marcó «Cancelar también en la web».
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export type WebEditRental = {
  status: "reserved" | "active" | "finished" | "cancelled" | string;
  wpBookingId: number | null;
  startAt: Date;
  endAt: Date;
  datesEditedAt: Date | null;
  vehicleEditedAt: Date | null;
  /** Precio editado en Andes (v229): su total se manda aunque no cambie otra cosa. */
  priceEditedAt: Date | null;
  bookingStartAt: Date | null;
  bookingEndAt: Date | null;
  bookingWpCarId: number | null;
  bookingCarIndex: number | null;
  bookingTotal: number | null;
  /** `pricing.total` (contrato de Andes), si hay. */
  contractTotal: number | null;
  vehicle: { ownership: string; wpCarId: number | null; wpCarIndex: number | null } | null;
};

export type WebEditPlan =
  | { action: "none" }
  | { action: "cancel" }
  | {
      action: "update";
      startAt: Date;
      endAt: Date;
      idcar: number;
      carindex: number | null;
      total: number | null;
      /** Qué cambia, para el historial y los tests: "fechas", "auto", "total". */
      changes: ("fechas" | "auto" | "total")[];
    };

const sameTime = (a: Date | null, b: Date | null) => a != null && b != null && a.getTime() === b.getTime();

export function planWebOrderEdit(rental: WebEditRental, cancelRequested: boolean, now: Date): WebEditPlan {
  if (rental.wpBookingId == null) return { action: "none" };
  if (rental.status === "cancelled") return cancelRequested ? { action: "cancel" } : { action: "none" };
  if (rental.status !== "reserved" && rental.status !== "active") return { action: "none" };
  // Sin lo que tiene la web (antes del primer sync con v216) no se sabe qué cambió.
  if (rental.bookingStartAt == null || rental.bookingEndAt == null || rental.bookingWpCarId == null) {
    return { action: "none" };
  }
  if (rental.endAt.getTime() < now.getTime() - DAY_MS) return { action: "none" };

  const datesDiffer =
    rental.datesEditedAt != null &&
    (!sameTime(rental.startAt, rental.bookingStartAt) || !sameTime(rental.endAt, rental.bookingEndAt));

  const v = rental.vehicle;
  const carEligible = rental.vehicleEditedAt != null && v != null && v.ownership === "own" && v.wpCarId != null;
  const carDiffers =
    carEligible && (v!.wpCarId !== rental.bookingWpCarId || (v!.wpCarIndex ?? null) !== (rental.bookingCarIndex ?? null));

  const total =
    rental.contractTotal != null &&
    (rental.bookingTotal == null || Math.abs(rental.contractTotal - rental.bookingTotal) >= 0.01)
      ? rental.contractTotal
      : null;
  const priceEdited = rental.priceEditedAt != null && total != null;

  if (!datesDiffer && !carDiffers && !priceEdited) return { action: "none" };
  const changes: ("fechas" | "auto" | "total")[] = [];
  if (datesDiffer) changes.push("fechas");
  if (carDiffers) changes.push("auto");
  if (total != null) changes.push("total");

  return {
    action: "update",
    startAt: datesDiffer ? rental.startAt : rental.bookingStartAt,
    endAt: datesDiffer ? rental.endAt : rental.bookingEndAt,
    idcar: carDiffers ? v!.wpCarId! : rental.bookingWpCarId,
    carindex: carDiffers ? (v!.wpCarIndex ?? null) : rental.bookingCarIndex,
    total,
    changes,
  };
}

export type WebEditTone = "ok" | "pending" | "error";

/** Recuadro del detalle de la reserva. */
export function webEditStatus(edit: {
  webStatus: string;
  webError: string | null;
  cancelRequested: boolean;
}): { tone: WebEditTone; text: string } {
  if (edit.webStatus === "failed") {
    return { tone: "error", text: `No se pudo actualizar la orden de la web: ${edit.webError ?? "error desconocido"}` };
  }
  if (edit.webStatus === "pending") {
    return { tone: "pending", text: edit.cancelRequested ? "Cancelando la orden en la web…" : "Mandando el cambio a la web…" };
  }
  return {
    tone: "ok",
    text: edit.cancelRequested ? "Orden cancelada también en la web." : "La orden de la web tiene los mismos datos que Andes.",
  };
}
