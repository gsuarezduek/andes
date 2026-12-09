/**
 * Horario del bot de WhatsApp (v170). Funciones puras: las usan el bot
 * (`respond.ts`), la acción que guarda la config y la UI.
 */
import { APP_TIME_ZONE } from "@/lib/datetime";

export type BotSchedule = { scheduleEnabled: boolean; scheduleFromHour: number; scheduleToHour: number };

/** Hora (0–23) de Mendoza de un instante. */
export function mendozaHour(date: Date): number {
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(
    date,
  );
  return Number(hour);
}

/**
 * ¿El bot puede responder ahora? Sin horario, siempre. El rango incluye la
 * hora "desde" y excluye la "hasta" (20 → 8: responde de 20:00 a 07:59). Si
 * desde > hasta, cruza la medianoche; desde = hasta = todo el día.
 */
export function isWithinBotSchedule(schedule: BotSchedule, now: Date): boolean {
  if (!schedule.scheduleEnabled) return true;
  const from = schedule.scheduleFromHour;
  const to = schedule.scheduleToHour;
  if (from === to) return true;
  const hour = mendozaHour(now);
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export function isValidScheduleHour(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23;
}

export function formatScheduleHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** "de 20:00 a 08:00" — o null si no hay horario (responde siempre). */
export function scheduleLabel(schedule: BotSchedule): string | null {
  if (!schedule.scheduleEnabled || schedule.scheduleFromHour === schedule.scheduleToHour) return null;
  return `de ${formatScheduleHour(schedule.scheduleFromHour)} a ${formatScheduleHour(schedule.scheduleToHour)}`;
}

/** "20–08 h", para el chip del inbox — o null si no hay horario. */
export function scheduleShortLabel(schedule: BotSchedule): string | null {
  if (!schedule.scheduleEnabled || schedule.scheduleFromHour === schedule.scheduleToHour) return null;
  const pad = (h: number) => String(h).padStart(2, "0");
  return `${pad(schedule.scheduleFromHour)}–${pad(schedule.scheduleToHour)} h`;
}
