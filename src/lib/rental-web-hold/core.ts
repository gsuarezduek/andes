/**
 * Reserva manual publicada en la web (v201): decide qué hacer en VikRentCar
 * para que la web tenga la misma ocupación que la reserva de Andes. Puro y
 * testeado; la llamada a la web está en `server.ts`.
 */

export type HoldRental = {
  status: string;
  startAt: Date;
  endAt: Date;
  wpBookingId: number | null;
  vehicle: { ownership: string; wpCarId: number | null; wpCarIndex: number | null } | null;
} | null;

export type HoldPublished = {
  wpOrderId: number | null;
  publishedCarId: number | null;
  publishedCarIndex: number | null;
  publishedStartAt: Date | null;
  publishedEndAt: Date | null;
};

export type HoldTarget = { idcar: number; carindex: number | null; startAt: Date; endAt: Date };

export type HoldPlan =
  /** La web ya tiene lo que corresponde (o es pasado y no se toca). */
  | { action: "none" }
  /** No va a la web, y no hay nada publicado: `reason` se muestra en la reserva. */
  | { action: "skip"; reason: string }
  | ({ action: "create" } & HoldTarget)
  | ({ action: "update" } & HoldTarget)
  /** Cambió el auto: se libera la orden vieja y se crea otra en el auto nuevo. */
  | ({ action: "move" } & HoldTarget)
  | { action: "release"; reason: string };

/** Lo que tendría que estar en la web: una ocupación, o nada y por qué. */
function desired(rental: HoldRental, now: Date): HoldTarget | { reason: string; past?: boolean } {
  if (!rental) return { reason: "Se borró la reserva." };
  if (rental.status === "cancelled") return { reason: "La reserva está cancelada." };
  if (rental.wpBookingId != null) return { reason: `La reserva ya tiene su orden de la web (#${rental.wpBookingId}).` };
  if (!rental.vehicle) return { reason: "Sin auto asignado: se bloquea en la web cuando se le asigne uno." };
  if (rental.vehicle.ownership !== "own" || rental.vehicle.wpCarId == null) return { reason: "El auto no está en la web." };
  // Lo que ya pasó no se toca: una devolución o un fin en el pasado no le
  // cambian nada a la web.
  if (rental.status === "finished" || rental.endAt <= now) {
    return { reason: "La reserva ya terminó antes de publicarse.", past: true };
  }
  return {
    idcar: rental.vehicle.wpCarId,
    carindex: rental.vehicle.wpCarIndex,
    startAt: rental.startAt,
    endAt: rental.endAt,
  };
}

export function planRentalWebHold(rental: HoldRental, published: HoldPublished, now: Date): HoldPlan {
  const want = desired(rental, now);
  if ("reason" in want) {
    if (published.wpOrderId == null) return { action: "skip", reason: want.reason };
    // Terminada con la orden puesta: queda como está, igual que una orden de la web.
    if (want.past) return { action: "none" };
    return { action: "release", reason: want.reason };
  }
  if (published.wpOrderId == null) return { action: "create", ...want };
  if (published.publishedCarId !== want.idcar || (published.publishedCarIndex ?? null) !== (want.carindex ?? null)) {
    return { action: "move", ...want };
  }
  if (
    published.publishedStartAt?.getTime() !== want.startAt.getTime() ||
    published.publishedEndAt?.getTime() !== want.endAt.getTime()
  ) {
    return { action: "update", ...want };
  }
  return { action: "none" };
}

/** Texto de la orden en VikRentCar (el plugin ≥ 1.14.0 además usa el nombre del cliente). */
export function holdOrderNote(clientName: string): string {
  return `Reserva de ${clientName} cargada en Andes`;
}

export type HoldStatusView = {
  tone: "ok" | "pending" | "error" | "muted";
  text: string;
};

/** Qué mostrar en la reserva sobre la web. */
export function rentalWebHoldStatus(hold: {
  webStatus: string;
  webError: string | null;
  wpOrderId: number | null;
}): HoldStatusView {
  if (hold.webStatus === "failed") {
    return { tone: "error", text: `No se pudo bloquear en la web: ${hold.webError ?? "error desconocido"}` };
  }
  if (hold.webStatus === "pending") return { tone: "pending", text: "Publicando en la web…" };
  if (hold.webStatus === "skipped") return { tone: "muted", text: hold.webError ?? "No va a la web." };
  if (hold.wpOrderId != null) return { tone: "ok", text: `Auto bloqueado en la web (orden #${hold.wpOrderId}).` };
  return { tone: "muted", text: hold.webError ?? "Liberado en la web." };
}

/**
 * ¿Se muestra el estado en la web en la reserva? Solo en reservas manuales
 * de un auto que está en la web; sin publicación (anteriores a v201), solo
 * mientras todavía puede importar.
 */
export function webHoldVisibility(
  rental: {
    origin: string;
    wpBookingId: number | null;
    status: string;
    endAt: Date;
    vehicle: { ownership: string; wpCarId: number | null } | null;
  },
  hasHold: boolean,
  now: Date = new Date(),
): "status" | "offer" | "hidden" {
  if (rental.origin !== "manual" || rental.wpBookingId != null) return "hidden";
  const inWeb = rental.vehicle != null && rental.vehicle.ownership === "own" && rental.vehicle.wpCarId != null;
  if (hasHold) return inWeb || rental.vehicle == null ? "status" : "hidden";
  const open = rental.status === "reserved" || rental.status === "active" || rental.status === "out_of_service";
  return inWeb && open && rental.endAt > now ? "offer" : "hidden";
}
