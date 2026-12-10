/**
 * Links de reserva del bot (v172): la URL de la web de reservas (VikRentCar en
 * mdzrentacar.com) con todo precargado, y el estado de un link. Puro: lo usan
 * el servidor, el calendario y los tests.
 *
 * Formato verificado contra el sitio real (2026-12-09): `task=oconfirm` abre
 * directo el paso final (datos del cliente y medio de pago), con el precio que
 * calcula la propia web.
 */
import { formatDateInput, formatTime, utcToVikRentCarUnix } from "@/lib/datetime";

export const WEB_BOOKING_BASE_URL = "https://mdzrentacar.com/alquilar-autos-en-mendoza/";
/** Página de WordPress donde vive VikRentCar (`Itemid` que usa el propio sitio). */
export const WEB_BOOKING_ITEM_ID = 34;
/**
 * Tipo de tarifa de VikRentCar (`priceid`). Andes no lo sincroniza: el sitio
 * real ofrece uno solo, el 1. Si se cargaran más, hay que traerlo por el plugin.
 */
export const WEB_BOOKING_PRICE_ID = 1;
/** Parámetro que identifica el link en la web (lo va a usar el parche de VikRentCar para no frenar al propio cliente). */
export const WEB_HOLD_PARAM = "andes_hold";

const DAY_SECONDS = 86_400;

/**
 * Días que cobra la web para un rango, con la regla de VikRentCar
 * (`carNotLocked`/búsqueda): días exactos de 24 h; un resto suma un día
 * entero salvo que no supere las horas de tolerancia (`hoursmorerb`, que
 * Andes no conoce: 0 por defecto). Mínimo 1.
 */
export function webBookingDays(startAt: Date, endAt: Date, toleranceHours = 0): number {
  const seconds = Math.round((endAt.getTime() - startAt.getTime()) / 1000);
  if (seconds <= DAY_SECONDS) return 1;
  const full = Math.floor(seconds / DAY_SECONDS);
  const rest = seconds - full * DAY_SECONDS;
  if (rest === 0 || rest <= toleranceHours * 3600) return full;
  return full + 1;
}

export type WebBookingInput = {
  wpCarId: number;
  startAt: Date;
  endAt: Date;
  pickupPlaceId: number;
  returnPlaceId: number;
  token: string;
};

/** Link al paso final de la web (datos del cliente y pago) con auto, fechas y lugares cargados. */
export function webBookingUrl(input: WebBookingInput): string {
  const params = new URLSearchParams({
    task: "oconfirm",
    carid: String(input.wpCarId),
    days: String(webBookingDays(input.startAt, input.endAt)),
    pickup: String(utcToVikRentCarUnix(input.startAt)),
    release: String(utcToVikRentCarUnix(input.endAt)),
    place: String(input.pickupPlaceId),
    returnplace: String(input.returnPlaceId),
    priceid: String(WEB_BOOKING_PRICE_ID),
    Itemid: String(WEB_BOOKING_ITEM_ID),
    [WEB_HOLD_PARAM]: input.token,
  });
  return `${WEB_BOOKING_BASE_URL}?${params.toString()}`;
}

/**
 * Búsqueda de la web con las mismas fechas y lugares, para volver a cotizar
 * desde un link vencido. Fechas como las pide el formulario del sitio
 * (dd/mm/aaaa). Si las fechas ya pasaron, la búsqueda vacía.
 */
export function webSearchUrl(
  input: { startAt: Date; endAt: Date; pickupPlaceId: number | null; returnPlaceId: number | null },
  now: Date,
): string {
  if (input.startAt <= now) return WEB_BOOKING_BASE_URL;
  const dmy = (d: Date) => formatDateInput(d).split("-").reverse().join("/");
  const [ph, pm] = formatTime(input.startAt).split(":").map(Number);
  const [rh, rm] = formatTime(input.endAt).split(":").map(Number);
  const params = new URLSearchParams({
    task: "search",
    pickupdate: dmy(input.startAt),
    pickuph: String(ph),
    pickupm: String(pm),
    releasedate: dmy(input.endAt),
    releaseh: String(rh),
    releasem: String(rm),
  });
  if (input.pickupPlaceId != null) params.set("place", String(input.pickupPlaceId));
  if (input.returnPlaceId != null) params.set("returnplace", String(input.returnPlaceId));
  return `${WEB_BOOKING_BASE_URL}?${params.toString()}`;
}

export type BookingLinkStatus = "none" | "active" | "expired" | "booked";

/** Estado de un presupuesto con link: activo (bloquea el auto), vencido o ya reservado en la web. */
export function bookingLinkStatus(
  q: { bookingToken: string | null; holdUntil: Date | null; bookedRentalId: string | null },
  now: Date,
): BookingLinkStatus {
  if (!q.bookingToken) return "none";
  if (q.bookedRentalId) return "booked";
  return q.holdUntil && q.holdUntil > now ? "active" : "expired";
}

/** Filtro de Prisma de los bloqueos vigentes (presupuestos con link activo).
 *  Los links de prueba del simulador ("Probar") se dibujan en el calendario
 *  pero no bloquean nada: probar en producción no puede frenar una reserva
 *  real (`includeTests` solo para reemplazar el link de prueba anterior). */
export function activeHoldWhere(now: Date, options: { includeTests?: boolean } = {}) {
  return {
    bookingToken: { not: null },
    bookedRentalId: null,
    holdUntil: { gt: now },
    ...(options.includeTests ? {} : { isTest: false }),
  };
}

/** Vistas previas de links (WhatsApp, Facebook…): no cuentan como que el cliente abrió el link. */
export function isLinkPreviewAgent(userAgent: string | null): boolean {
  return /whatsapp|facebookexternalhit|facebot|telegrambot|slackbot|twitterbot|discordbot|linkedinbot|skypeuripreview/i.test(
    userAgent ?? "",
  );
}

/** Opciones de "Bloqueo del link de reserva" (Bot → Personalidad). 30 es el default (decisión del dueño, v172). */
export const BOOKING_LINK_MINUTES_OPTIONS = [15, 30, 45, 60, 90, 120] as const;

export function isValidBookingLinkMinutes(n: number): boolean {
  return (BOOKING_LINK_MINUTES_OPTIONS as readonly number[]).includes(n);
}
