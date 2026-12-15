/**
 * Link al alta de una reserva (`/rentals/new`) precargada desde el Calendario
 * (v230): con el rango marcado («Crear la reserva con estos días») o desde un
 * presupuesto («Pasar a reserva», que lleva todo lo del presupuesto). Las
 * fechas van como `YYYY-MM-DDTHH:mm` en hora de Mendoza. Puro.
 */
export function newRentalHref(p: {
  vehicleId?: string | null;
  start?: string | null;
  end?: string | null;
  conversationId?: string | null;
  quoteId?: string | null;
}): string {
  const q = new URLSearchParams();
  if (p.quoteId) q.set("quote", p.quoteId);
  if (p.vehicleId) q.set("vehicle", p.vehicleId);
  if (p.start) q.set("from", p.start);
  if (p.end) q.set("to", p.end);
  if (p.conversationId) q.set("chat", p.conversationId);
  const s = q.toString();
  return s ? `/rentals/new?${s}` : "/rentals/new";
}

const WALL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Fecha y hora de la URL, si tiene la forma esperada. */
export function wallTimeParam(v: string | undefined): string | null {
  return v && WALL_TIME.test(v) ? v : null;
}
