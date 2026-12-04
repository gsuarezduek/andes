import type { WhatsAppCategory, WhatsAppJobStatus, WhatsAppLostReason, WhatsAppSource } from "@prisma/client";

/** Etiquetas en pantalla de los enums del inbox. Sin `server-only`: las usa el cliente. */

type Tone = "neutral" | "emerald" | "amber" | "red" | "blue" | "orange" | "violet";

export const CATEGORIES: { value: WhatsAppCategory; label: string; short: string; tone: Tone }[] = [
  { value: "inquiry", label: "Consulta de alquiler", short: "Consulta", tone: "blue" },
  { value: "booking", label: "Reserva existente / logística", short: "Reserva", tone: "emerald" },
  { value: "claim", label: "Reclamo / daños", short: "Reclamo", tone: "red" },
  { value: "payment", label: "Pago", short: "Pago", tone: "violet" },
  { value: "job", label: "Postulación laboral", short: "CV", tone: "orange" },
  { value: "vendor", label: "Proveedor / spam", short: "Proveedor", tone: "neutral" },
  { value: "courtesy", label: "Cortesía", short: "Cortesía", tone: "neutral" },
];

export const categoryInfo = (value: WhatsAppCategory) => CATEGORIES.find((c) => c.value === value)!;

export function parseCategory(value: unknown): WhatsAppCategory | null {
  return CATEGORIES.find((c) => c.value === value)?.value ?? null;
}

export const JOB_STATUSES: { value: WhatsAppJobStatus | "new"; label: string; tone: Tone }[] = [
  { value: "new", label: "Nuevo", tone: "amber" },
  { value: "seen", label: "Visto", tone: "neutral" },
  { value: "interview", label: "Entrevista", tone: "emerald" },
  { value: "discarded", label: "Descartado", tone: "red" },
];

export const SOURCES: { value: WhatsAppSource; label: string }[] = [
  { value: "google", label: "Google" },
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "website", label: "Página web" },
  { value: "referral", label: "Recomendación" },
];

export const LOST_REASONS: { value: WhatsAppLostReason; label: string }[] = [
  { value: "price", label: "Precio" },
  { value: "no_availability", label: "Sin disponibilidad" },
  { value: "rented_elsewhere", label: "Alquiló en otro lado" },
  { value: "no_reply", label: "No contestó más" },
  { value: "other", label: "Otro" },
];
