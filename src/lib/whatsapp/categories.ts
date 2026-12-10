import type {
  WhatsAppCategory,
  WhatsAppChatStatus,
  WhatsAppJobStatus,
  WhatsAppLostReason,
  WhatsAppSource,
} from "@prisma/client";
import type { AlertKey } from "@/lib/whatsapp/labels";

/**
 * Etiquetas en pantalla de los enums del inbox (v175: listas cerradas, la IA
 * solo elige de acá). Sin `server-only`: las usa el cliente.
 */

export type Tone = "neutral" | "emerald" | "amber" | "red" | "blue" | "orange" | "violet";

/** Tema del chat. */
export const CATEGORIES: { value: WhatsAppCategory; label: string; short: string; tone: Tone }[] = [
  { value: "new_booking", label: "Reserva nueva", short: "Reserva nueva", tone: "blue" },
  { value: "booking_change", label: "Cambio de reserva", short: "Cambio", tone: "emerald" },
  { value: "receipt", label: "Comprobante", short: "Comprobante", tone: "violet" },
  { value: "claim", label: "Reclamo o daño", short: "Reclamo", tone: "red" },
  { value: "vendor", label: "Proveedor", short: "Proveedor", tone: "neutral" },
  { value: "job", label: "Postulación", short: "Postulación", tone: "orange" },
  { value: "other", label: "Otro", short: "Otro", tone: "neutral" },
];

export const categoryInfo = (value: WhatsAppCategory) => CATEGORIES.find((c) => c.value === value)!;

/** "Sin tema" elegido a mano (v179): la IA no le pone uno. */
export const NO_TOPIC = "none";

export function parseCategory(value: unknown): WhatsAppCategory | null {
  return CATEGORIES.find((c) => c.value === value)?.value ?? null;
}

/** Estado del chat: uno solo por chat. */
export const STATUSES: { value: WhatsAppChatStatus; label: string; hint: string; tone: Tone }[] = [
  { value: "new", label: "Nuevo", hint: "Todavía no se cotizó", tone: "neutral" },
  { value: "quoted", label: "Cotizado", hint: "Le mandamos precio", tone: "blue" },
  { value: "to_confirm", label: "A confirmar", hint: "Falta el pago", tone: "amber" },
  { value: "confirmed", label: "Confirmado", hint: "Reserva confirmada o pagada", tone: "emerald" },
  { value: "lost", label: "Perdido", hint: "No reservó", tone: "red" },
];

export const statusInfo = (value: WhatsAppChatStatus) => STATUSES.find((s) => s.value === value)!;

export function parseStatus(value: unknown): WhatsAppChatStatus | null {
  return STATUSES.find((s) => s.value === value)?.value ?? null;
}

/** Alertas: se pueden combinar. */
export const ALERTS: { value: AlertKey; label: string; hint: string; tone: Tone }[] = [
  { value: "transfer", label: "Transferido", hint: "Lo atiende una persona", tone: "red" },
  { value: "followUp", label: "Hacer seguimiento", hint: "Hay algo pendiente con este cliente", tone: "blue" },
  { value: "urgent", label: "Urgente", hint: "Retiro próximo, reclamo o palabra sensible", tone: "red" },
];

export function parseAlert(value: unknown): AlertKey | null {
  return ALERTS.find((a) => a.value === value)?.value ?? null;
}

/** Cómo nos conoció. Null en la base = "Directo". */
export const SOURCES: { value: WhatsAppSource; label: string }[] = [
  { value: "instagram", label: "Instagram" },
  { value: "google", label: "Google" },
  { value: "website", label: "Web" },
  { value: "referral", label: "Recomendación" },
  { value: "repeat_customer", label: "Cliente repetido" },
  { value: "facebook", label: "Facebook" },
];

export const DIRECT_SOURCE_LABEL = "Directo";

export function sourceLabel(value: WhatsAppSource | null): string {
  return SOURCES.find((s) => s.value === value)?.label ?? DIRECT_SOURCE_LABEL;
}

export const JOB_STATUSES: { value: WhatsAppJobStatus | "new"; label: string; tone: Tone }[] = [
  { value: "new", label: "Nuevo", tone: "amber" },
  { value: "seen", label: "Visto", tone: "neutral" },
  { value: "interview", label: "Entrevista", tone: "emerald" },
  { value: "discarded", label: "Descartado", tone: "red" },
];

export const LOST_REASONS: { value: WhatsAppLostReason; label: string }[] = [
  { value: "price", label: "Precio" },
  { value: "no_availability", label: "Sin disponibilidad" },
  { value: "rented_elsewhere", label: "Alquiló en otro lado" },
  { value: "no_reply", label: "No contestó más" },
  { value: "other", label: "Otro" },
];
