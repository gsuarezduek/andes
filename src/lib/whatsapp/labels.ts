import type { WhatsAppCategory, WhatsAppChatStatus } from "@prisma/client";

/**
 * Etiquetas del chat de WhatsApp (v175), en tres grupos:
 * - Estado (uno solo): Nuevo, Cotizado, A confirmar, Confirmado, Perdido.
 * - Alertas (combinables): Transferido, Hacer seguimiento, Urgente.
 * - Tema y fuente: listas cerradas en `categories.ts`.
 *
 * Reglas puras, sin `server-only`: las usan el listado (cliente), las
 * consultas, el bot y los tests.
 */

const HOUR_MS = 3_600_000;

// --- Estado ---------------------------------------------------------------

/** Avance comercial: una regla automática solo mueve el estado hacia adelante. Perdido vale como Nuevo (el cliente puede volver). */
export const STATUS_RANK: Record<WhatsAppChatStatus, number> = {
  new: 0,
  lost: 0,
  quoted: 1,
  to_confirm: 2,
  confirmed: 3,
};

/**
 * A qué estado lleva una regla automática, o null si no cambia nada. Nunca
 * retrocede y nunca pisa lo que eligió una persona, salvo "Confirmado" por la
 * reserva vinculada (es un hecho, no una suposición).
 */
export function nextAutoStatus(
  current: WhatsAppChatStatus,
  manual: boolean,
  target: WhatsAppChatStatus,
  opts: { fromRental?: boolean } = {},
): WhatsAppChatStatus | null {
  if (current === target) return null;
  if (manual && !(target === "confirmed" && opts.fromRental)) return null;
  if (STATUS_RANK[target] <= STATUS_RANK[current]) return null;
  return target;
}

export type StatusRules = { ruleQuoted: boolean; ruleToConfirm: boolean; ruleConfirmed: boolean };

/**
 * El estado que le toca al chat por lo que pasó, para "volver a automático"
 * (v179): se recalcula desde cero con las mismas reglas, en vez de quedarse
 * con lo último que eligió una persona. La consulta marcada perdida (a mano,
 * con motivo) pesa más que lo cotizado; la reserva confirmada, más que todo.
 */
export function autoStatusFromFacts(
  f: { rentalConfirmed: boolean; inquiryLost: boolean; toConfirm: boolean; priceSent: boolean },
  rules: StatusRules,
): WhatsAppChatStatus {
  if (rules.ruleConfirmed && f.rentalConfirmed) return "confirmed";
  if (f.inquiryLost) return "lost";
  if (rules.ruleToConfirm && f.toConfirm) return "to_confirm";
  if (rules.ruleQuoted && f.priceSent) return "quoted";
  return "new";
}

/**
 * ¿Un mensaje nuestro trae un precio? "$ 45.000", "USD 120", "u$s 80",
 * "120.000 pesos". Misma expresión que la migración de v175 usó para los
 * chats viejos.
 */
const PRICE_RE = /(\$|u\$s|usd|ars)\s?\d|\d[\d.,]*\s?(pesos|d[oó]lares)/i;

export function mentionsPrice(text: string | null | undefined): boolean {
  return Boolean(text && PRICE_RE.test(text));
}

/** La reserva vinculada cuenta como confirmada o pagada: en curso, terminada, o reservada y confirmada en la web. */
export function rentalCountsAsConfirmed(r: { status: string; bookingConfirmed: boolean }): boolean {
  return r.status === "active" || r.status === "finished" || (r.status === "reserved" && r.bookingConfirmed);
}

// --- Alertas --------------------------------------------------------------

type TransferFields = { transferredAt: Date | null; lastOutboundAt: Date | null };

/**
 * "Transferido": el bot derivó a una persona. Se resuelve solo apenas hay una
 * salida (humano, o el bot si lo reactivan) posterior a la derivación: el
 * propio mensaje de derivación se manda antes de marcarla, así que no cuenta.
 */
export function transferActive(c: TransferFields): boolean {
  if (!c.transferredAt) return false;
  return !(c.lastOutboundAt && c.lastOutboundAt.getTime() > c.transferredAt.getTime());
}

type FollowUpFields = {
  followUpAt: Date | null;
  followUpByTeam: boolean;
  lastInboundAt: Date | null;
  status: WhatsAppChatStatus;
};

/**
 * "Hacer seguimiento". Dos casos:
 * - El bot cotizó y el cliente quedó en responder: se resuelve solo cuando el
 *   cliente vuelve a escribir.
 * - Para el equipo (comprobante a verificar, o marcado a mano): sigue hasta
 *   que alguien lo apaga o el chat queda Confirmado.
 * En los dos, un chat Confirmado ya no necesita seguimiento.
 */
export function followUpActive(c: FollowUpFields): boolean {
  if (!c.followUpAt || c.status === "confirmed") return false;
  if (c.followUpByTeam) return true;
  return !(c.lastInboundAt && c.lastInboundAt.getTime() > c.followUpAt.getTime());
}

export type UrgentReason = "manual" | "alert_word" | "claim" | "pickup";

export const URGENT_REASON_LABEL: Record<UrgentReason, string> = {
  manual: "marcado a mano",
  alert_word: "palabra sensible",
  claim: "reclamo sin contestar",
  pickup: "retiro próximo",
};

/** "No es urgente" a mano apaga la urgencia calculada por este tiempo. */
export const URGENT_DISMISS_HOURS = 24;

type UrgencyFields = {
  urgentAt: Date | null;
  urgentDismissedAt: Date | null;
  alertAt: Date | null;
  category: WhatsAppCategory | null;
  status: WhatsAppChatStatus;
};

/**
 * Por qué el chat es Urgente, o null. Manda lo puesto a mano; si no, una
 * palabra sensible sin atender, un reclamo que espera respuesta o un retiro
 * dentro de `urgentHours` (0 = esa regla apagada).
 */
export function urgency(
  c: UrgencyFields,
  ctx: { now: Date; pickupAt: Date | null; urgentHours: number; owesReply: boolean },
): UrgentReason | null {
  if (c.urgentAt) return "manual";
  if (c.urgentDismissedAt && ctx.now.getTime() - c.urgentDismissedAt.getTime() < URGENT_DISMISS_HOURS * HOUR_MS) {
    return null;
  }
  if (c.alertAt) return "alert_word";
  if (c.category === "claim" && ctx.owesReply) return "claim";
  if (ctx.pickupAt && ctx.urgentHours > 0 && c.status !== "lost") {
    const until = ctx.pickupAt.getTime() - ctx.now.getTime();
    if (until >= 0 && until <= ctx.urgentHours * HOUR_MS) return "pickup";
  }
  return null;
}

export type ChatAlerts = { transfer: boolean; followUp: boolean; urgent: UrgentReason | null };

export type AlertKey = "transfer" | "followUp" | "urgent";

export function hasAlert(alerts: ChatAlerts, key: AlertKey): boolean {
  return key === "urgent" ? alerts.urgent != null : alerts[key];
}

// --- Orden por prioridad --------------------------------------------------

/**
 * Orden dentro de "Prioridad" después de urgentes y retiros próximos (ver
 * `priorityRank` en triage.ts): transferidos, no leídos, A confirmar, con
 * seguimiento, cotizados y el resto.
 */
export function triageRank(c: { alerts: ChatAlerts; unread: boolean; status: WhatsAppChatStatus }): number {
  if (c.alerts.transfer) return 0;
  if (c.unread) return 1;
  if (c.status === "to_confirm") return 2;
  if (c.alerts.followUp) return 3;
  if (c.status === "quoted") return 4;
  return 5;
}
