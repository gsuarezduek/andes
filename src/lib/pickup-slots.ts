/**
 * Turnos de entrega (v282): cupo de entregas (retiros) por turno fijo de 30
 * minutos en hora de Mendoza, para que el bot de WhatsApp no siga ofreciendo
 * un horario que ya está lleno. Es un aviso, nunca un bloqueo: el cliente que
 * insiste reserva igual en el turno lleno (decisión del dueño).
 *
 * Puro (sin Prisma): lo usan `getPickupSlotStatus` (pickup-slots-server.ts),
 * el bot, la API para agentes y los tests.
 */
import { formatDateTimeInput, formatTime, mendozaWallTimeToUtc } from "@/lib/datetime";

/** Duración de cada turno fijo: HH:00 cubre de :00 a :29 y HH:30, de :30 a :59. */
export const PICKUP_SLOT_MINUTES = 30;
/** Tope global de entregas por turno, sin distinguir lugar (oficina, aeropuerto, hotel u otro). */
export const MAX_DELIVERIES_PER_SLOT = 2;

const DAY_MINUTES = 24 * 60;

/** Lo que reciben el bot y la API en `pickup_slot` (nombres pedidos por el dueño). */
export type PickupSlotStatus = {
  /** Hora de retiro pedida, HH:MM de Mendoza. */
  requested_time: string;
  /** Turno fijo que la contiene ("10:00" para las 10:15). */
  slot: string;
  /** Entregas ya agendadas en ese turno (reservas vigentes y links de reserva activos). */
  deliveries_count: number;
  max_deliveries: number;
  /** `deliveries_count >= max_deliveries`. */
  is_full: boolean;
  /**
   * Con el turno lleno, el próximo turno fijo del mismo día con lugar (al menos
   * 30 minutos después). null si no está lleno o si no queda ninguno ese día.
   */
  next_available_slot: string | null;
};

export type PickupSlotOptions = {
  slotMinutes?: number;
  maxDeliveries?: number;
  /** No se propone un turno que ya empezó (consultas por hoy). */
  now?: Date;
};

const pad = (n: number) => String(n).padStart(2, "0");
const minuteLabel = (minute: number) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;

/** Día ("YYYY-MM-DD") y minuto de inicio del turno (desde las 00:00 de Mendoza) de un instante. */
export function pickupSlotOf(at: Date, slotMinutes = PICKUP_SLOT_MINUTES): { day: string; minute: number } {
  const [day, time] = formatDateTimeInput(at).split("T");
  const [h, m] = time.split(":").map(Number);
  const minute = h * 60 + m;
  return { day, minute: minute - (minute % slotMinutes) };
}

/** Instante UTC en que empieza un turno. */
export function pickupSlotStartUtc(day: string, minute: number): Date {
  return mendozaWallTimeToUtc(`${day}T${minuteLabel(minute)}`);
}

/** Desde y hasta (exclusivo) qué instantes hay que traer de la base para evaluar el turno de `pickupAt`: de su turno al fin de ese día. */
export function pickupSlotQueryWindow(pickupAt: Date, slotMinutes = PICKUP_SLOT_MINUTES): { from: Date; to: Date } {
  const { day, minute } = pickupSlotOf(pickupAt, slotMinutes);
  return {
    from: pickupSlotStartUtc(day, minute),
    // 23:59 + 1 minuto = medianoche de Mendoza, sin calcular el día siguiente a mano.
    to: new Date(mendozaWallTimeToUtc(`${day}T23:59`).getTime() + 60_000),
  };
}

/**
 * Estado del turno de `pickupAt` contra los retiros ya agendados
 * (`deliveries`: el `startAt` de cada reserva o link que cuenta, ver
 * `getPickupSlotStatus`). Si está lleno, busca el próximo turno con lugar en
 * el mismo día. Hoy no hay un horario de entregas configurado en Andes (el
 * «horario de atención» de Bot → Bandeja es solo para el tiempo sin respuesta
 * de los chats): la búsqueda llega hasta el turno de las 23:30.
 */
export function computePickupSlotStatus(pickupAt: Date, deliveries: Date[], options: PickupSlotOptions = {}): PickupSlotStatus {
  const slotMinutes = options.slotMinutes ?? PICKUP_SLOT_MINUTES;
  const max = options.maxDeliveries ?? MAX_DELIVERIES_PER_SLOT;
  const { day, minute } = pickupSlotOf(pickupAt, slotMinutes);

  const countBySlot = new Map<number, number>();
  for (const d of deliveries) {
    const s = pickupSlotOf(d, slotMinutes);
    if (s.day === day) countBySlot.set(s.minute, (countBySlot.get(s.minute) ?? 0) + 1);
  }
  const count = countBySlot.get(minute) ?? 0;
  const isFull = count >= max;

  let next: string | null = null;
  if (isFull) {
    for (let m = minute + slotMinutes; m < DAY_MINUTES; m += slotMinutes) {
      if (options.now && pickupSlotStartUtc(day, m) < options.now) continue;
      if ((countBySlot.get(m) ?? 0) < max) {
        next = minuteLabel(m);
        break;
      }
    }
  }

  return {
    requested_time: formatTime(pickupAt),
    slot: minuteLabel(minute),
    deliveries_count: count,
    max_deliveries: max,
    is_full: isFull,
    next_available_slot: next,
  };
}
