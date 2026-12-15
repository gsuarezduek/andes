import type { WhatsAppCategory } from "@prisma/client";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { keyToDate } from "@/lib/rooms/dates";
import type { ChatAlerts } from "@/lib/whatsapp/labels";
import { isInternalChat } from "@/lib/whatsapp/categories";

/**
 * Reglas puras del inbox de WhatsApp. Sin `server-only`: las usan el listado
 * (cliente), las consultas y los tests.
 */

type Marks = { markedUnreadAt?: Date | null; lastReadAt: Date | null; lastOutboundAt: Date | null };

/** "Marcar como no leído" a mano: vale hasta que alguien abre el hilo o contesta. */
export function isMarkedUnread(c: Marks): boolean {
  if (!c.markedUnreadAt) return false;
  const at = c.markedUnreadAt.getTime();
  return !(c.lastReadAt && c.lastReadAt.getTime() >= at) && !(c.lastOutboundAt && c.lastOutboundAt.getTime() >= at);
}

// --- Palabras sensibles ---------------------------------------------------

/** Minúsculas y sin tildes, pero conservando la ñ ("danos el precio" no es "daños"). */
function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/ñ/g, "ñ")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Primera palabra sensible que aparece en el texto. Compara desde el comienzo
 * de palabra y sin el plural: "daños" también encuentra "daño", y "reclamo"
 * encuentra "reclamos".
 */
export function findAlertTerm(text: string | null | undefined, words: string[]): string | null {
  if (!text) return null;
  const haystack = normalizeForMatch(text);
  for (const word of words) {
    const needle = normalizeForMatch(word).trim().replace(/(?<=\p{L}{3})s$/u, "");
    if (needle && new RegExp(`(^|[^\\p{L}])${escapeRegExp(needle)}`, "u").test(haystack)) return word;
  }
  return null;
}

// --- Tiempo sin respuesta -------------------------------------------------

export type SlaConfig = { slaMinutes: number; businessOpenHour: number; businessCloseHour: number };

/** Pasados estos días, un chat sin contestar ya no es una urgencia: no se cuenta el tiempo. */
export const SLA_MAX_AGE_DAYS = 7;

const DAY_MS = 86_400_000;

/** Minutos entre dos instantes que caen dentro del horario de atención (todos los días, hora de Mendoza). */
export function businessMinutesBetween(from: Date, to: Date, openHour: number, closeHour: number): number {
  if (to <= from || closeHour <= openHour) return 0;
  const at = (dayKey: string, hour: number) =>
    hour >= 24
      ? mendozaWallTimeToUtc(`${dayKey}T00:00`).getTime() + DAY_MS
      : mendozaWallTimeToUtc(`${dayKey}T${String(hour).padStart(2, "0")}:00`).getTime();
  let total = 0;
  // Mediodía de cada día: evita caer en el día de al lado por el huso.
  let cursor = mendozaWallTimeToUtc(`${formatDateInput(from)}T12:00`).getTime();
  const lastKey = formatDateInput(to);
  for (;;) {
    const key = formatDateInput(new Date(cursor));
    const start = Math.max(from.getTime(), at(key, openHour));
    const end = Math.min(to.getTime(), at(key, closeHour));
    if (end > start) total += end - start;
    if (key >= lastKey) break;
    cursor += DAY_MS;
  }
  return Math.floor(total / 60_000);
}

/** Temas que no esperan una respuesta con apuro (y un "gracias" suelto, `courtesyOnly`). */
const NO_SLA: ReadonlySet<WhatsAppCategory> = new Set(["job", "vendor", "team"]);

export type SlaStatus = { minutes: number; level: "ok" | "warn" | "late" };

/** Cuánto hace (en horario comercial) que el cliente espera, o null si no hay nada que contestar. */
export function slaStatus(
  c: { awaitingSince: Date | null; category: WhatsAppCategory | null; courtesyOnly?: boolean; archivedAt: Date | null },
  config: SlaConfig,
  now: Date,
): SlaStatus | null {
  if (!c.awaitingSince || c.archivedAt || c.courtesyOnly || (c.category && NO_SLA.has(c.category))) return null;
  if (now.getTime() - c.awaitingSince.getTime() > SLA_MAX_AGE_DAYS * DAY_MS) return null;
  const minutes = businessMinutesBetween(c.awaitingSince, now, config.businessOpenHour, config.businessCloseHour);
  return { minutes, level: minutes > config.slaMinutes ? "late" : minutes * 2 > config.slaMinutes ? "warn" : "ok" };
}

/** "45 min", "3 h 10 min". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Días sin mensajes tras los que una conversación deja de pedir respuesta y se cierra sola (si está prendido). */
export const INACTIVE_DAYS = 30;

type LastMessages = { lastInboundAt: Date | null; lastOutboundAt: Date | null; handledAt: Date | null; archivedAt: Date | null };

/** Reserva vinculada al chat (`rentalId`): solo hace falta el estado y la devolución. */
type LinkedRental = { status: string; endAt: Date } | null;

/** Lo último de la conversación lo escribió el cliente (las salidas cuentan equipo, bot y ecos del teléfono). */
function clientWroteLast(c: LastMessages): boolean {
  return c.lastInboundAt != null && (c.lastOutboundAt == null || c.lastOutboundAt.getTime() < c.lastInboundAt.getTime());
}

/**
 * La reserva vinculada ya terminó (Finalizada o Cancelada) y el cliente no
 * escribió después de la devolución prevista (`endAt`): lo que quedó sin
 * contestar es de esa reserva y ya no hace falta responderlo (v181).
 */
function closedRentalCovers(lastInboundAt: Date, rental: LinkedRental | undefined): boolean {
  if (!rental || (rental.status !== "finished" && rental.status !== "cancelled")) return false;
  return lastInboundAt.getTime() <= rental.endAt.getTime();
}

/** Texto del tooltip de la pestaña: tiene que decir lo mismo que `owesReply`. */
export const OWES_REPLY_HELP =
  `Lo último lo escribió el cliente hace menos de ${INACTIVE_DAYS} días y nadie contestó. ` +
  "No cuentan las cerradas, los chats internos (Equipo o Proveedor elegidos a mano), las marcadas como respondidas o leídas a mano (hasta que el cliente vuelva a escribir) " +
  "ni las que tienen la reserva vinculada Finalizada o Cancelada, salvo que el cliente haya escrito después de la fecha de devolución.";

/**
 * "Por responder" (y el número del Inicio): no está cerrada, lo último lo
 * escribió el cliente hace menos de `INACTIVE_DAYS` y nadie la marcó como
 * respondida o leída a mano después (`handledAt`: "Marcar como respondido" y
 * "Marcar leída", v147/v181). Tampoco cuenta si la reserva vinculada terminó
 * y el cliente no escribió después de la devolución (`closedRentalCovers`).
 * Un chat interno (Equipo o Proveedor a mano, v231) nunca cuenta.
 * La usan el listado, el chat y `getWhatsAppReminders`.
 */
export function owesReply(
  c: LastMessages & { rental?: LinkedRental } & Parameters<typeof isInternalChat>[0],
  now: Date,
): boolean {
  if (c.archivedAt || isInternalChat(c) || !clientWroteLast(c)) return false;
  const lastInboundAt = c.lastInboundAt!;
  if (c.handledAt && c.handledAt.getTime() >= lastInboundAt.getTime()) return false;
  if (closedRentalCovers(lastInboundAt, c.rental)) return false;
  return now.getTime() - lastInboundAt.getTime() < INACTIVE_DAYS * DAY_MS;
}

/** "Esperando al cliente": no está cerrada y lo último lo escribimos nosotros (equipo o bot). */
export function awaitsClient(c: LastMessages): boolean {
  return !c.archivedAt && c.lastOutboundAt != null && !clientWroteLast(c);
}

// --- Prioridad del listado ------------------------------------------------

/** Retiro o devolución que cae hoy (hora de Mendoza). */
export type TodayEvent = { kind: "pickup" | "return"; at: Date };

export function rentalToday(
  r: { status: string; bookingConfirmed: boolean; startAt: Date; endAt: Date },
  now: Date,
): TodayEvent | null {
  const today = formatDateInput(now);
  if (r.status === "reserved" && r.bookingConfirmed && formatDateInput(r.startAt) === today) {
    return { kind: "pickup", at: r.startAt };
  }
  if (r.status === "active" && formatDateInput(r.endAt) === today) return { kind: "return", at: r.endAt };
  return null;
}

/** Una consulta con retiro dentro de estos días es "próxima". */
export const UPCOMING_INQUIRY_DAYS = 14;

/**
 * 0 = Urgente con algo pendiente de nuestro lado (reclamo, palabra sensible,
 * retiro próximo, a mano), 1 = espera algo de nosotros y retira/devuelve hoy
 * o consulta por un retiro próximo, 2 = el resto (ahí manda `triageRank`, ver
 * labels.ts).
 */
export function priorityRank(
  c: {
    alerts: ChatAlerts;
    awaitingSince: Date | null;
    unread: boolean;
    inquiryStart: Date | null;
    today?: TodayEvent | null;
  },
  now: Date,
): 0 | 1 | 2 {
  const pending = c.awaitingSince != null || c.unread || c.alerts.transfer;
  if (c.alerts.urgent === "manual" || c.alerts.urgent === "alert_word" || c.alerts.urgent === "claim") return 0;
  if (c.alerts.urgent === "pickup" && pending) return 0;
  if (c.today && pending) return 1;
  if (c.inquiryStart && pending) {
    const days = Math.round((c.inquiryStart.getTime() - keyToDate(formatDateInput(now)).getTime()) / DAY_MS);
    if (days >= 0 && days <= UPCOMING_INQUIRY_DAYS) return 1;
  }
  return 2;
}
