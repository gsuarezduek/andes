import type { Tone } from "@/components/ui/badge";

export const FINE_STATUSES = ["pending", "notified", "charged", "paid_by_company", "disputed", "dismissed"] as const;
export type FineStatus = (typeof FINE_STATUSES)[number];

export const FINE_STATUS_LABEL: Record<FineStatus, string> = {
  pending: "Nueva",
  notified: "Avisada al cliente",
  charged: "Cobrada al cliente",
  paid_by_company: "Pagada por la empresa",
  disputed: "Descargo presentado",
  dismissed: "Anulada / no corresponde",
};

export const FINE_STATUS_TONE: Record<FineStatus, Tone> = {
  pending: "red",
  notified: "amber",
  charged: "emerald",
  paid_by_company: "neutral",
  disputed: "blue",
  dismissed: "neutral",
};

export function isFineStatus(v: string): v is FineStatus {
  return (FINE_STATUSES as readonly string[]).includes(v);
}

/** Primer día del mes de Mendoza de una fecha "YYYY-MM-DD". */
export function monthKeyOf(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export function monthLabel(monthKey: string): string {
  return `${MONTHS[Number(monthKey.slice(5, 7)) - 1]} ${monthKey.slice(0, 4)}`;
}
