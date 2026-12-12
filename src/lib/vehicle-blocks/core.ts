import { splitQuoteRange } from "@/lib/quote-estimate";

/**
 * Bloqueos de autos (v198): lógica pura, sin base ni red. La usan el server
 * (alta/cambios/publicación en la web), el sync y la UI.
 */

/** Marca que andes-sync deja en `orders.adminnotes` de la orden de VikRentCar. */
export const ANDES_BLOCK_MARK = "andes-block:";

/** "…andes-block:abc123…" → "abc123" (mismo criterio que el plugin). Sin marca → null. */
export function parseAndesBlockRef(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const m = /andes-block:([A-Za-z0-9_-]{6,64})/.exec(notes);
  return m ? m[1]! : null;
}

/**
 * Filtro de Prisma de los bloqueos que ocupan el auto entre `startAt` y
 * `endAt` (no liberados). Todo control nuevo de "auto ocupado" lo suma, igual
 * que `activeHoldWhere` para las pre-reservas del bot.
 */
export function overlappingBlockWhere(startAt: Date, endAt: Date) {
  return { releasedAt: null, startAt: { lt: endAt }, endAt: { gt: startAt } };
}

/** Bloqueos vigentes (sin liberar), sin mirar fechas. */
export function activeBlockWhere() {
  return { releasedAt: null };
}

export type WebBlockState = {
  wpOrderId: number | null;
  releasedAt: Date | null;
  endAt: Date;
};

export type WebBlockVehicle = {
  ownership: "own" | "third_party";
  wpCarId: number | null;
};

/**
 * Qué hay que hacer en la web para que tenga lo mismo que Andes:
 * - `create`: el bloqueo no existe todavía en la web.
 * - `update`: ya existe; se mandan las fechas y el motivo actuales.
 * - `release`: se liberó en Andes y la web todavía lo tiene.
 * - `skip`: no corresponde publicarlo (auto que no está en la web, o un
 *   bloqueo que ya terminó y nunca llegó a la web).
 * - `none`: no hay nada que hacer (liberado que nunca llegó a la web).
 */
export type WebBlockAction = "create" | "update" | "release" | "skip" | "none";

export function planWebBlockAction(block: WebBlockState, vehicle: WebBlockVehicle, now: Date): WebBlockAction {
  if (block.releasedAt) return block.wpOrderId != null ? "release" : "none";
  if (vehicle.ownership !== "own" || vehicle.wpCarId == null) return "skip";
  if (block.wpOrderId == null) return block.endAt.getTime() <= now.getTime() ? "skip" : "create";
  return "update";
}

export type VehicleBlockWebStatusValue = "pending" | "synced" | "failed" | "skipped";

/** Texto corto del estado en la web, para el calendario y el detalle. */
export function webBlockStatusLabel(status: VehicleBlockWebStatusValue, released: boolean): string {
  switch (status) {
    case "synced":
      return released ? "Liberado también en la web" : "Bloqueado también en la web";
    case "pending":
      return "Publicando en la web…";
    case "failed":
      return released ? "No se pudo liberar en la web (se reintenta solo)" : "No se pudo bloquear en la web (se reintenta solo)";
    case "skipped":
      return "Solo en Andes";
  }
}

/** "2026-12-21" → "21/12/2026". */
function dayLabel(key: string): string {
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Rango de un bloqueo como lo cargó el empleado: sin horarios, días completos
 * ("del 21/12/2026 al 23/12/2026"; el fin guardado es la medianoche del día
 * siguiente). Con horario, la hora junto a su día.
 */
export function formatBlockRange(startAt: Date, endAt: Date): string {
  const r = splitQuoteRange(startAt, endAt);
  const from = `${dayLabel(r.startDayKey)}${r.pickupTime ? ` ${r.pickupTime}` : ""}`;
  const to = `${dayLabel(r.endDayKey)}${r.returnTime ? ` ${r.returnTime}` : ""}`;
  return from === to ? `el ${from}` : `del ${from} al ${to}`;
}
