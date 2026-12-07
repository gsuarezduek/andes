import type { Draft } from "./types";

/**
 * Qué hacer con el vehículo de un borrador guardado en el dispositivo al
 * reabrir el wizard (v160).
 *
 * El borrador guarda `vehicleId` y además `vehicleBaseline`: la unidad que
 * tenía la reserva cuando se empezó la entrega. Comparando las dos con la
 * unidad ACTUAL de la reserva se distinguen dos casos que antes se confundían:
 *
 * - `reassigned`: la unidad de la reserva cambió por fuera del wizard (detalle
 *   del alquiler, sync). Manda la reserva: el borrador viejo apuntaba a otro
 *   auto, y restaurarlo hacía que la pantalla mostrara el auto nuevo mientras
 *   el guardado mandaba el viejo (el control de solapamiento chocaba con quien
 *   tuviera ese auto).
 * - `swapped`: el empleado cambió de unidad DENTRO del wizard ("Cambiar
 *   unidad") y recargó la página. Se conserva, pero hay que volver a pedir el
 *   auto al servidor (revalida que siga libre y trae km/daños).
 * - `keep`: mismo auto, o reserva sin unidad asignada en la que el empleado
 *   eligió una del selector.
 */
export type SavedVehicleOutcome =
  | { kind: "keep" }
  | { kind: "reassigned" }
  | { kind: "swapped"; vehicleId: string };

export function reconcileSavedVehicle(
  currentVehicleId: string,
  saved: { vehicleId?: unknown; vehicleBaseline?: unknown },
): SavedVehicleOutcome {
  const savedVehicleId = typeof saved.vehicleId === "string" ? saved.vehicleId : "";
  const hasBaseline = typeof saved.vehicleBaseline === "string";
  // Borradores de antes de v160 (sin baseline): no se puede saber si hubo un
  // cambio de unidad dentro del wizard. Si la reserva tiene unidad, manda esa
  // (lo que se ve es lo que se guarda); si sigue sin unidad, se respeta la
  // que el empleado eligió del selector.
  const savedBaseline = hasBaseline
    ? (saved.vehicleBaseline as string)
    : currentVehicleId === ""
      ? ""
      : savedVehicleId;

  if (savedBaseline !== currentVehicleId) return { kind: "reassigned" };
  if (currentVehicleId !== "" && savedVehicleId !== "" && savedVehicleId !== currentVehicleId) {
    return { kind: "swapped", vehicleId: savedVehicleId };
  }
  return { kind: "keep" };
}

/**
 * Campos del borrador que dependen del auto físico (y la firma, que se dio
 * sobre ese auto): se descartan cuando la unidad cambió. Los toma del
 * borrador fresco (`fresh`, armado con la unidad actual de la reserva).
 */
export function vehicleBoundReset(fresh: Draft): Partial<Draft> {
  return {
    vehicleId: fresh.vehicleId,
    vehicleBaseline: fresh.vehicleBaseline,
    km: fresh.km,
    kmConfirmed: false,
    fuelLevel: 0,
    checklist: {},
    damages: [],
    signatureKey: undefined,
    signaturePendingId: undefined,
    signatureUploadFailed: false,
  };
}
