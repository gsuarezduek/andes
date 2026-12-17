/** Meses "YYYY-MM" de la pantalla de consumo de la IA (hora Mendoza). Puro. */
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";

export function currentMonth(now: Date = new Date()): string {
  return formatDateInput(now).slice(0, 7);
}

export function isMonthKey(value: string | undefined): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** `ym` desplazado `delta` meses. */
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const LABEL = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "America/Argentina/Mendoza" });

/** "2026-12" → "Diciembre de 2026". */
export function monthLabel(ym: string): string {
  const label = LABEL.format(mendozaWallTimeToUtc(`${ym}-15T12:00`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}
