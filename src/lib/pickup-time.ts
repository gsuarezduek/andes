/**
 * Hora real de retiro (v293): el auto salió antes o después de lo pactado
 * (`Rental.startAt`). Lógica pura (sin DB ni React), compartida entre el wizard
 * de entrega, su guardado y «Cambiar fecha u horario».
 *
 * Decisiones del dueño: el retiro toma la hora real; la devolución queda como
 * se pactó y sin cargo, salvo que el empleado elija cobrar las horas de más o
 * adelantar la devolución.
 */
import { roundMoney } from "@/lib/contract";
import { formatDateTime, formatTime, formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { quoteDaysBreakdown } from "@/lib/quote-estimate";

const MINUTE = 60_000;
const DAY_MS = 24 * 60 * MINUTE;

/** Hasta esta diferencia con lo pactado, la entrega no pregunta nada. */
export const PICKUP_DIFF_MINUTES = 30;
/** Margen por un teléfono con el reloj adelantado (igual que «Volvió el auto»). */
const CLOCK_MARGIN_MS = 10 * MINUTE;
/** Más lejos que esto de lo pactado se toma como un error de tipeo. */
const MAX_EARLY_DAYS = 30;

/** Qué hacer con las horas de más de un retiro anticipado. */
export const PICKUP_RETURN_MODES = ["keep", "charge", "shift"] as const;
export type PickupReturnMode = (typeof PICKUP_RETURN_MODES)[number];

/** Lo que manda el wizard si el empleado confirmó otra hora de salida. */
export type PickupInput = {
  /** "YYYY-MM-DDTHH:mm" en hora de Mendoza. */
  at: string;
  returnMode: PickupReturnMode;
  /** Cargo por las horas de más, ya sumado a `pricing.total` (moneda del contrato). */
  charge?: number;
};

/** Hora de un `datetime-local` como instante; null si está vacía o a medio tipear. */
export function parsePickupTime(wall: string | null | undefined): Date | null {
  if (!wall) return null;
  try {
    const d = mendozaWallTimeToUtc(wall);
    return Number.isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

export function pickupDiffers(agreed: Date, actual: Date): boolean {
  return Math.abs(actual.getTime() - agreed.getTime()) > PICKUP_DIFF_MINUTES * MINUTE;
}

/** Por qué una hora de salida no sirve, o null si está bien. */
export function pickupTimeIssue(at: Date, agreed: Date, endAt: Date, now: Date): string | null {
  if (at.getTime() > now.getTime() + CLOCK_MARGIN_MS) return "La hora en que salió el auto no puede ser futura.";
  if (at.getTime() >= endAt.getTime()) return "La hora en que salió el auto tiene que ser anterior a la devolución.";
  if (at.getTime() < agreed.getTime() - MAX_EARLY_DAYS * DAY_MS) {
    return "Revisá la fecha en que salió el auto: es muy anterior a la pactada.";
  }
  return null;
}

/** Días a cobrar de un período, con las horas de resto como fracción de día. */
function rateDays(startAt: Date, endAt: Date, extraHourPercent: number | null | undefined): number {
  const { days, extraHours } = quoteDaysBreakdown(startAt, endAt, extraHourPercent);
  if (extraHours === 0) return days;
  // Sin % de hora extra, el resto se cobra como un día (criterio de `lateReturnCharge`).
  return extraHourPercent == null ? days + 1 : days + (extraHours * extraHourPercent) / 100;
}

/**
 * Cargo sugerido por salir antes: lo que vale el período real menos lo que ya
 * está contratado (lo pactado o los días del contrato, lo que sea más). 0 = las
 * horas de más entran en lo ya cobrado. Null = falta la tarifa diaria.
 */
export function earlyPickupCharge(input: {
  agreed: Date;
  actual: Date;
  endAt: Date;
  contractDays?: number | null;
  dailyRate?: number | null;
  extraHourPercent?: number | null;
}): number | null {
  const { agreed, actual, endAt, contractDays, dailyRate, extraHourPercent } = input;
  if (actual >= agreed) return 0;
  const covered = Math.max(rateDays(agreed, endAt, extraHourPercent), contractDays ?? 0);
  const extra = rateDays(actual, endAt, extraHourPercent) - covered;
  if (extra <= 1e-9) return 0;
  if (dailyRate == null || !Number.isFinite(dailyRate)) return null;
  return roundMoney(extra * dailyRate);
}

/** Período que queda en la reserva con la hora real de salida. */
export function pickupPeriod(
  agreed: Date,
  endAt: Date,
  actual: Date,
  returnMode: PickupReturnMode,
): { startAt: Date; endAt: Date } {
  const early = agreed.getTime() - actual.getTime();
  return {
    startAt: actual,
    endAt: returnMode === "shift" && early > 0 ? new Date(endAt.getTime() - early) : endAt,
  };
}

/** "45 min", "2 h", "1 h 55 min", "1 d 2 h". */
export function durationLabel(minutes: number): string {
  const total = Math.abs(Math.round(minutes));
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  return [d ? `${d} d` : "", h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
}

/** La hora sola si es el mismo día que `other`; si no, con la fecha. */
export function timeOrDateTime(date: Date, other: Date): string {
  return formatDateInput(date) === formatDateInput(other) ? formatTime(date) : formatDateTime(date);
}

/** Constancia de una corrección con el auto ya entregado (puede no ser la primera). */
export function pickupCorrectionNote(before: Date, after: Date): string {
  return `Se corrigió la hora de retiro: figuraba ${formatDateTime(before)}, salió ${formatDateTime(after)}.`;
}

/**
 * Constancia del cambio en la entrega para las notas de la reserva: la hora pactada deja de
 * estar en la reserva, así que queda escrita acá.
 */
export function pickupChangeNote(input: {
  agreed: Date;
  actual: Date;
  endAt: Date;
  nextEndAt: Date;
  chargeLabel?: string | null;
}): string {
  const { agreed, actual, endAt, nextEndAt, chargeLabel } = input;
  const early = actual < agreed;
  const parts = [
    `Hora de retiro: pactada ${formatDateTime(agreed)}, real ${formatDateTime(actual)} (${durationLabel(
      (actual.getTime() - agreed.getTime()) / MINUTE,
    )} ${early ? "antes" : "después"}).`,
  ];
  if (nextEndAt.getTime() !== endAt.getTime()) {
    parts.push(`La devolución pasa de ${formatDateTime(endAt)} a ${formatDateTime(nextEndAt)}.`);
  }
  if (chargeLabel) parts.push(`Se cobraron ${chargeLabel} por las horas de más.`);
  else if (early && nextEndAt.getTime() === endAt.getTime()) parts.push("Sin cargo por las horas de más.");
  return parts.join(" ");
}
