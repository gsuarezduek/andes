import "server-only";

import type { Prisma, Rental, RentalStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { isRentalVerified } from "@/lib/rental-verification";
import { computeRentalPayments, paymentAccent, type PaymentAccent } from "@/lib/rental-payments";
import { seasonDateRange, seasonFromYear } from "@/lib/sync/rates";
import { keyToDate, nightsBetween } from "@/lib/rooms/dates";
import { roomBarGeometry } from "@/lib/rooms/geometry";
import { toBookingViews, bookingGuestLabel, countsAsOccupancy, BOOKING_PAYMENTS_COUNT } from "@/lib/rooms/queries";
import { addDaysToKey } from "@/lib/rooms/ical";
import { roomPaidTotal, type RoomPaymentForBalance } from "@/lib/rooms/payments";
import { getUsdRateHistory } from "@/lib/usd-rate-queries";
import { getSpecialDatesMap } from "@/lib/special-dates-queries";
import { placeCode, type PlaceCode } from "@/lib/place-code";
import { env } from "@/lib/env";
import { bookingLinkStatus } from "@/lib/booking-links/web";
import { parseBookingReceipts } from "@/lib/booking-receipts";

/** Un link de reserva vencido se sigue dibujando este tiempo, para hacer el seguimiento (v172). */
const EXPIRED_LINK_VISIBLE_MS = 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

// Única vista rodante del Calendario (antes había presets de 22 días/Mes/90
// días; se sacaron a pedido del dueño para no duplicar la misma info en
// distintas densidades de columna — ver `calendar-row.tsx` para cómo se
// decide qué mostrar en cada barra según el ancho real de columna). Con
// `centerOffsetDays` (35%/65%) da 31 atrás + hoy + 58 adelante — el "~30
// atrás / ~60 adelante" pedido, navegable con el scroll horizontal de la
// grilla en vez de tener que ir clickeando Anterior/Siguiente.
export const WIDE_DAYS = 90;

/** Fracción de los días "no-hoy" de la ventana que se muestran ANTES de hoy
 *  (el resto, después) — pedido del dueño: se prioriza ver más para
 *  adelante que para atrás, no un centrado simétrico. */
const BACKWARD_RATIO = 0.35;

/**
 * Cuántos días quedan ANTES de hoy en una ventana de `days` columnas: el 35%
 * de los días restantes (`days - 1`) van antes, el 65% después (ej. 31 días →
 * 11 antes + hoy + 19 después). Pura y testeable — separada de
 * `getCalendarData` (que además pega a la DB).
 */
export function centerOffsetDays(days: number): number {
  return Math.round((days - 1) * BACKWARD_RATIO);
}

/** Un tramo alquilado de un auto dentro de la ventana visible. */
export type CalendarBar = {
  rentalId: string;
  /** Índice de la primera columna (día) ocupada, ya recortado a la ventana. */
  startIndex: number;
  /** Cantidad de columnas que abarca la barra. */
  span: number;
  clientName: string;
  status: string;
  /** Reserva confirmada en VikRentCar. `false` = standby → barra naranja. */
  confirmed: boolean;
  /** Comprobantes de pago subidos en la web (v177), para el tooltip. */
  receiptCount?: number;
  /** Nota de la reserva (custdata de VikRentCar), para el tooltip. */
  note: string | null;
  /** Nombres de conductores adicionales, para el tooltip. */
  extraDrivers: string[];
  /** Instantes reales del alquiler (para mostrar fecha/hora en el tooltip). */
  startAt: Date;
  endAt: Date;
  /** Modelo pactado cuando la reserva no tiene unidad asignada. */
  bookingModel: string | null;
  /** Lugar de retiro/devolución (`Rental.bookingPickupPlace`/`bookingReturnPlace`,
   *  texto libre de VikRentCar) — crudo, para el tooltip. */
  pickupPlace: string | null;
  returnPlace: string | null;
  /** Código corto (OFI/AER/HOT/OTR, ver `src/lib/place-code.ts`) — se muestra
   *  junto al horario en la barra, con más prioridad que el nombre del
   *  cliente (pedido del dueño: el lugar importa más que el nombre). `null`
   *  si VikRentCar no trajo el dato. */
  pickupPlaceCode: PlaceCode | null;
  returnPlaceCode: PlaceCode | null;
  /** Notas del equipo sin resolver → notificación roja sobre la barra. */
  activeNotes: CalendarNote[];
  /** Carril vertical dentro de la fila (0 = arriba). Solo > 0 cuando esta
   *  barra se solapa en fechas con otra del mismo auto — ver `assignLanes`. */
  lane: number;
  /** Marca de pago (ver `paymentAccent` en src/lib/rental-payments.ts): solo
   *  se calcula para Activo/Confirmado, `null` en el resto. */
  paymentAccent: PaymentAccent;
  /** Saldo pendiente, solo cuando `paymentAccent === "pending"` (para el tooltip). */
  balance: number | null;
  /** Verificada por un admin (ver `isRentalVerified`) → tilde en la barra. */
  verified: boolean;
  verifiedAt: Date | null;
  verifiedByName: string | null;
};

/** Nota interna del equipo sobre el auto, aún sin resolver. */
export type CalendarNote = {
  id: string;
  text: string;
  authorName: string | null;
  createdAt: Date;
};

/** Presupuesto/borrador (ver `RentalQuote`) recortado a la ventana visible —
 *  no es una reserva real, se dibuja en un carril aparte, más angosto. */
export type CalendarQuoteBar = {
  quoteId: string;
  vehicleId: string;
  startIndex: number;
  span: number;
  /** Fechas reales del presupuesto (sin recortar a la ventana visible) —
   *  para el formulario de edición, que muestra el rango real aunque se
   *  haya scrolleado a otra parte del calendario. */
  startAt: Date;
  endAt: Date;
  clientName: string | null;
  note: string | null;
  estimatedTotal: number | null;
  /** Lugar de retiro/devolución (catálogo de VikRentCar) y traslado. */
  pickupPlaceId: number | null;
  pickupPlaceName: string | null;
  returnPlaceId: number | null;
  returnPlaceName: string | null;
  deliveryFee: number | null;
  createdByName: string | null;
  createdById: string | null;
  conversationId: string | null;
  conversationLabel: string | null;
  /** Link de reserva del bot (v172): "active" bloquea el auto hasta `holdUntil`. */
  link: {
    status: "active" | "expired";
    holdUntil: Date | null;
    url: string;
    isTest: boolean;
    openedAt: Date | null;
  } | null;
  lane: number;
};

/** Bloqueo del auto (v198: service, uso propio…) recortado a la ventana.
 *  Ocupa el auto como una reserva: comparte los carriles de las barras. */
export type CalendarBlockBar = {
  blockId: string;
  vehicleId: string;
  startIndex: number;
  span: number;
  /** Fechas reales (sin recortar), para el formulario de edición. */
  startAt: Date;
  endAt: Date;
  reason: string;
  createdByName: string | null;
  createdAt: Date;
  webStatus: "pending" | "synced" | "failed" | "skipped";
  webError: string | null;
  wpOrderId: number | null;
  lane: number;
};

export type CalendarRow = {
  id: string;
  plate: string | null;
  /** Apodo cargado en la ficha del auto — cuando existe, es la referencia
   *  principal de la fila (por delante de patente y marca/modelo). */
  name: string | null;
  /** Solo el modelo (sin marca) — línea secundaria compacta en mobile. */
  model: string | null;
  label: string;
  /** Tarifa de referencia (1 día), traída de VikRentCar (`Vehicle.dailyRate`).
   *  `null` si el modelo no tiene tarifa cargada, o la fila es una reserva sin
   *  unidad asignada. */
  dailyRate: number | null;
  /** Modelo de VikRentCar (`Vehicle.wpCarId`): define qué lugares de
   *  retiro/devolución ofrece el presupuestador (ver `placesForCar`). */
  wpCarId: number | null;
  /** Titular del auto (solo filas de `ownership: "third_party"`, `null` en
   *  el resto) — se muestra en vez de la tarifa, que casi siempre va vacía
   *  para un auto que no sincroniza con VikRentCar. */
  ownerName: string | null;
  /** Auto en service / fuera de servicio → fila resaltada en rosa claro. */
  outOfService: boolean;
  bars: CalendarBar[];
  /** Bloqueos del auto (v198), en los mismos carriles que `bars`. */
  blocks: CalendarBlockBar[];
  /** Cantidad de carriles que necesita esta fila (>1 = tiene alquileres
   *  solapados en fechas, casi siempre para revisar). La fila se dibuja
   *  `laneCount` veces más alta para que ninguna barra tape a otra. */
  laneCount: number;
  /** Notas del equipo sin resolver → notificación roja sobre la patente. */
  activeNotes: CalendarNote[];
  /** Presupuestos vigentes para este auto en la ventana (siempre `[]` en las
   *  filas `unassigned`: un presupuesto siempre tiene `vehicleId`). */
  quotes: CalendarQuoteBar[];
  quoteLaneCount: number;
  /** Temporadas de ESTE auto (filtradas por `Vehicle.wpCarId`, a diferencia
   *  de `CalendarColumn.seasons` que es fleet-wide y solo alimenta el
   *  marcador visual del encabezado) vigentes HOY — permite reconstruir la
   *  tarifa base a partir de `Vehicle.dailyRate` (que el sync ya trae con la
   *  temporada de hoy aplicada). `[]` si el auto no tiene `wpCarId` mapeado.
   *  Ver `estimateQuoteTotal`. */
  todaySeasons: CalendarColumnSeason[];
  /** Temporadas de ESTE auto por cada día de la ventana visible (paralelo a
   *  `columns`), para recalcular el precio del presupuesto día por día. */
  seasonsByDay: CalendarColumnSeason[][];
};

/** Temporada de VikRentCar (`SeasonRate`) vigente un día puntual del calendario. */
export type CalendarColumnSeason = {
  diffPercent: number;
  /** Rango completo de la temporada ("YYYY-MM-DD"), no solo este día — para el tooltip. */
  from: string;
  to: string;
};

export type CalendarColumn = {
  /** "YYYY-MM-DD" en hora de Mendoza. */
  key: string;
  day: number;
  /** Etiqueta corta de día de semana ("lun", "mar", …). */
  weekday: string;
  /** Etiqueta de mes ("ene", "feb", …), sólo en la primera columna de cada mes. */
  monthLabel: string | null;
  isToday: boolean;
  isWeekend: boolean;
  /** Temporadas con aumento vigentes ese día (todos los modelos afectados
   *  se resumen acá — el aumento se aplica a toda la flota al mismo tiempo). */
  seasons: CalendarColumnSeason[];
  /** Feriado/día especial cargado en Horarios (ver `/horarios`) — se resalta en amarillo. */
  special: { label: string } | null;
};

/** Estadía de una habitación en la grilla. `startIndex`/`span` van en MEDIAS
 *  columnas (siempre pares: una columna entera por noche — ver `roomBarGeometry`). */
export type RoomCalendarBar = {
  bookingId: string;
  roomId: string;
  startIndex: number;
  span: number;
  clippedStart: boolean;
  clippedEnd: boolean;
  lane: number;
  guest: string;
  source: "airbnb" | "booking" | "other" | "manual";
  isBlock: boolean;
  /** Fechas reales ("YYYY-MM-DD"), sin recortar a la ventana. */
  startDate: string;
  endDate: string;
  nights: number;
  notes: string | null;
  externalLabel: string | null;
  totalAmount: number;
  currency: "ars" | "usd";
  /** Cobrado en la moneda del total (ingresos de Caja vinculados). */
  paid: number;
};

export type RoomCalendarRow = {
  id: string;
  name: string;
  nightlyRate: number | null;
  checkInTime: string;
  checkOutTime: string;
  bars: RoomCalendarBar[];
  laneCount: number;
};

export type CalendarData = {
  columns: CalendarColumn[];
  rows: CalendarRow[];
  /** Vehículos de terceros, entre los autos propios y las Habitaciones.
   *  Mismo tipo `CalendarRow` que la flota: con contratos/acta reales (ver
   *  v78), una reserva de un auto de tercero es un `Rental` más. */
  thirdPartyRows: CalendarRow[];
  /** Habitaciones (alquiler temporario), debajo de los autos. */
  roomRows: RoomCalendarRow[];
  /** Reservas sin unidad asignada (una fila por reserva; incluye sin confirmar). */
  unassigned: CalendarRow[];
  from: string;
  prevFrom: string;
  nextFrom: string;
  todayFrom: string;
  days: number;
  /** Mes calendario ("YYYY-MM") si la vista está anclada a un mes específico
   *  en vez de la ventana rodante (`WIDE_DAYS`) — `null` en modo rodante. */
  month: string | null;
  prevMonth: string;
  nextMonth: string;
  todayMonth: string;
};

const WEEKDAY_FMT = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Mendoza",
  weekday: "short",
});
const MONTH_FMT = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Mendoza",
  month: "short",
});

/** Normaliza un "YYYY-MM-DD" válido; si no lo es, devuelve el día de hoy (Mendoza). */
function normalizeFrom(raw: string | undefined): string {
  const today = formatDateInput(new Date());
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return today;
  // Que sea una fecha real (rechaza 2026-13-40, etc.).
  const asUtc = mendozaWallTimeToUtc(`${raw}T00:00`);
  if (Number.isNaN(asUtc.getTime())) return today;
  return raw;
}

/** Suma `n` días a un "YYYY-MM-DD" de Mendoza y devuelve otro "YYYY-MM-DD". */
function addDays(from: string, n: number): string {
  const start = mendozaWallTimeToUtc(`${from}T00:00`);
  return formatDateInput(new Date(start.getTime() + n * DAY_MS));
}

/** Valida un "YYYY-MM" (mes calendario específico); `null` si no es válido —
 *  a diferencia de `normalizeFrom`, acá no hay fallback: un mes inválido
 *  simplemente no activa el modo "mes específico" (cae a la ventana rodante). */
export function normalizeMonth(raw: string | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}$/.test(raw)) return null;
  const month = Number(raw.slice(5, 7));
  if (month < 1 || month > 12) return null;
  return raw;
}

/** Cantidad de días de un mes calendario ("YYYY-MM"). Pura, sin zona horaria
 *  (es aritmética de calendario, no depende de dónde se mire el reloj). */
export function daysInMonth(ym: string): number {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Mes "YYYY-MM" desplazado `delta` meses (positivo o negativo), cruzando años. */
export function shiftMonth(ym: string, delta: number): string {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const total = year * 12 + (month - 1) + delta;
  const newYear = Math.floor(total / 12);
  const newMonth = (total % 12) + 1;
  return `${newYear}-${String(newMonth).padStart(2, "0")}`;
}

type RentalRow = {
  id: string;
  vehicleId: string | null;
  clientName: string;
  status: RentalStatus;
  bookingConfirmed: boolean;
  bookingReceipts: Prisma.JsonValue;
  startAt: Date;
  endAt: Date;
  bookingNote: string | null;
  bookingModel: string | null;
  additionalDrivers: unknown;
  teamNotes: { id: string; text: string; createdAt: Date; createdByName: string }[];
} & Pick<
  Rental,
  | "pricing"
  | "bookingTotal"
  | "bookingPaid"
  | "verifiedAt"
  | "verifiedByName"
  | "bookingPickupPlace"
  | "bookingReturnPlace"
>;

function extraDriverNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((d) =>
      d && typeof d === "object" && "name" in d
        ? String((d as { name?: unknown }).name ?? "").trim()
        : "",
    )
    .filter((n) => n.length > 0);
}

/** Construye la barra de un alquiler recortada a la ventana [windowStart, days). */
function toBar(
  r: RentalRow,
  windowStart: Date,
  days: number,
): CalendarBar | null {
  const relStart = (r.startAt.getTime() - windowStart.getTime()) / DAY_MS;
  const relEnd = (r.endAt.getTime() - windowStart.getTime()) / DAY_MS;
  const startIndex = Math.max(0, Math.floor(relStart));
  const endIndex = Math.min(days - 1, Math.ceil(relEnd) - 1);
  if (endIndex < startIndex) return null;
  const payments = computeRentalPayments(r);
  const accent = paymentAccent(r.status, r.bookingConfirmed, payments);
  const verified = isRentalVerified(r);
  return {
    rentalId: r.id,
    startIndex,
    span: endIndex - startIndex + 1,
    clientName: r.clientName?.trim() || "Sin nombre",
    status: r.status,
    confirmed: r.bookingConfirmed,
    receiptCount: parseBookingReceipts(r.bookingReceipts).length,
    note: r.bookingNote?.trim() || null,
    extraDrivers: extraDriverNames(r.additionalDrivers),
    startAt: r.startAt,
    endAt: r.endAt,
    bookingModel: r.bookingModel,
    pickupPlace: r.bookingPickupPlace,
    returnPlace: r.bookingReturnPlace,
    pickupPlaceCode: placeCode(r.bookingPickupPlace),
    returnPlaceCode: placeCode(r.bookingReturnPlace),
    activeNotes: r.teamNotes.map((n) => ({
      id: n.id,
      text: n.text,
      authorName: n.createdByName,
      createdAt: n.createdAt,
    })),
    lane: 0,
    paymentAccent: accent,
    balance: accent === "pending" ? payments.balance : null,
    verified,
    verifiedAt: verified ? r.verifiedAt : null,
    verifiedByName: verified ? r.verifiedByName : null,
  };
}

type QuoteRow = {
  id: string;
  vehicleId: string;
  startAt: Date;
  endAt: Date;
  clientName: string | null;
  note: string | null;
  estimatedTotal: unknown; // Prisma Decimal | null
  pickupPlaceId: number | null;
  pickupPlaceName: string | null;
  returnPlaceId: number | null;
  returnPlaceName: string | null;
  deliveryFee: unknown; // Prisma Decimal | null
  createdById: string | null;
  createdByName: string | null;
  conversationId: string | null;
  conversation: { phoneE164: string; customer: { name: string | null } | null } | null;
  bookingToken: string | null;
  holdUntil: Date | null;
  bookedRentalId: string | null;
  isTest: boolean;
  linkOpenedAt: Date | null;
};

/** Construye la barra de un presupuesto recortada a la ventana — mismo
 *  recorte de `toBar`, sin nada de lo específico de `Rental`. */
function toQuoteBar(q: QuoteRow, windowStart: Date, days: number): CalendarQuoteBar | null {
  const relStart = (q.startAt.getTime() - windowStart.getTime()) / DAY_MS;
  const relEnd = (q.endAt.getTime() - windowStart.getTime()) / DAY_MS;
  const startIndex = Math.max(0, Math.floor(relStart));
  const endIndex = Math.min(days - 1, Math.ceil(relEnd) - 1);
  if (endIndex < startIndex) return null;
  const conversationName = q.conversation?.customer?.name?.trim() || q.conversation?.phoneE164 || null;
  const status = bookingLinkStatus(q, new Date());
  return {
    quoteId: q.id,
    vehicleId: q.vehicleId,
    startIndex,
    span: endIndex - startIndex + 1,
    startAt: q.startAt,
    endAt: q.endAt,
    clientName: q.clientName?.trim() || null,
    note: q.note?.trim() || null,
    estimatedTotal: q.estimatedTotal == null ? null : Number(q.estimatedTotal),
    pickupPlaceId: q.pickupPlaceId,
    pickupPlaceName: q.pickupPlaceName,
    returnPlaceId: q.returnPlaceId,
    returnPlaceName: q.returnPlaceName,
    deliveryFee: q.deliveryFee == null ? null : Number(q.deliveryFee),
    createdByName: q.createdByName,
    createdById: q.createdById,
    conversationId: q.conversationId,
    conversationLabel: conversationName,
    link:
      q.bookingToken && (status === "active" || status === "expired")
        ? {
            status,
            holdUntil: q.holdUntil,
            url: `${env.appUrl}/r/${q.bookingToken}`,
            isTest: q.isTest,
            openedAt: q.linkOpenedAt,
          }
        : null,
    lane: 0,
  };
}

type BlockRow = {
  id: string;
  vehicleId: string;
  startAt: Date;
  endAt: Date;
  reason: string;
  createdByName: string | null;
  createdAt: Date;
  webStatus: CalendarBlockBar["webStatus"];
  webError: string | null;
  wpOrderId: number | null;
};

/** Barra de un bloqueo recortada a la ventana (mismo recorte que `toQuoteBar`). */
function toBlockBar(b: BlockRow, windowStart: Date, days: number): CalendarBlockBar | null {
  const relStart = (b.startAt.getTime() - windowStart.getTime()) / DAY_MS;
  const relEnd = (b.endAt.getTime() - windowStart.getTime()) / DAY_MS;
  const startIndex = Math.max(0, Math.floor(relStart));
  const endIndex = Math.min(days - 1, Math.ceil(relEnd) - 1);
  if (endIndex < startIndex) return null;
  return {
    blockId: b.id,
    vehicleId: b.vehicleId,
    startIndex,
    span: endIndex - startIndex + 1,
    startAt: b.startAt,
    endAt: b.endAt,
    reason: b.reason,
    createdByName: b.createdByName,
    createdAt: b.createdAt,
    webStatus: b.webStatus,
    webError: b.webError,
    wpOrderId: b.wpOrderId,
    lane: 0,
  };
}

/** Reservas y bloqueos de un auto comparten carriles: un bloqueo encimado a
 *  una reserva tiene que verse aparte, no tapado. */
function laneBarsAndBlocks(bars: CalendarBar[], blocks: CalendarBlockBar[]) {
  type Item = { startIndex: number; span: number; bar?: CalendarBar; block?: CalendarBlockBar };
  const items: Item[] = [
    ...bars.map((bar) => ({ startIndex: bar.startIndex, span: bar.span, bar })),
    ...blocks.map((block) => ({ startIndex: block.startIndex, span: block.span, block })),
  ];
  const { bars: laned, laneCount } = assignLanes(items);
  return {
    bars: laned.filter((i) => i.bar).map((i) => ({ ...i.bar!, lane: i.lane })),
    blocks: laned.filter((i) => i.block).map((i) => ({ ...i.block!, lane: i.lane })),
    laneCount,
  };
}

/**
 * Asigna un carril a cada barra de un mismo auto: si dos se solapan en
 * columnas (mismo día ocupado por ambas), la segunda pasa al siguiente
 * carril libre en vez de dibujarse encima de la primera. Sin solapamientos,
 * todas quedan en el carril 0 (el caso normal, fila de altura simple).
 * Algoritmo greedy de partición de intervalos, por orden de inicio. Genérica
 * (barras reales y presupuestos comparten el mismo cálculo de carriles, cada
 * uno en su propio track — ver `toQuoteBar`/`CalendarQuoteBar`).
 */
export function assignLanes<T extends { startIndex: number; span: number }>(
  bars: T[],
): { bars: (T & { lane: number })[]; laneCount: number } {
  const sorted = [...bars].sort((a, b) => a.startIndex - b.startIndex || b.span - a.span);
  const laneLastEnd: number[] = []; // último endIndex ocupado por carril
  const withLanes = sorted.map((bar) => {
    const endIndex = bar.startIndex + bar.span - 1;
    let lane = laneLastEnd.findIndex((end) => end < bar.startIndex);
    if (lane === -1) lane = laneLastEnd.length;
    laneLastEnd[lane] = endIndex;
    return { ...bar, lane };
  });
  return { bars: withLanes, laneCount: Math.max(1, laneLastEnd.length) };
}

/** Fila cruda de `SeasonRate` tal como llega de la base. `carIds` es opcional
 *  porque `seasonsForDay` (fleet-wide) no lo necesita — solo lo usa
 *  `seasonsForDayAndCar`. */
export type SeasonRateRow = {
  fromSeconds: number;
  toSeconds: number;
  year: number | null;
  diffPercent: number;
  carIds?: number[];
};

/**
 * Temporadas vigentes un día puntual, a partir de las filas crudas de
 * `SeasonRate` — **sin filtrar por auto** (fleet-wide): es lo que alimenta el
 * marcador visual del encabezado ("temporada con aumento" sobre la columna),
 * donde no importa a qué modelo puntual aplica cada una. Pura y testeable —
 * separada de `getCalendarData`.
 */
export function seasonsForDay(seasonRates: SeasonRateRow[], day: Date): CalendarColumnSeason[] {
  return seasonRates.flatMap((s) => {
    const fromYear = seasonFromYear({ from: s.fromSeconds, to: s.toSeconds, year: s.year }, day);
    if (fromYear == null) return [];
    const range = seasonDateRange({ from: s.fromSeconds, to: s.toSeconds }, fromYear);
    return [{ diffPercent: Number(s.diffPercent), from: range.start, to: range.end }];
  });
}

/**
 * Temporadas vigentes un día puntual **para un auto puntual** (filtra por
 * `wpCarId`, mismo criterio que `computeDailyRate` en src/lib/sync/rates.ts)
 * — a diferencia de `seasonsForDay`, esto sí importa para calcular plata: dos
 * autos pueden tener temporadas distintas el mismo día. `[]` si el auto no
 * tiene `wpCarId` mapeado (no hay forma de saber si le aplica alguna).
 */
export function seasonsForDayAndCar(
  seasonRates: SeasonRateRow[],
  day: Date,
  wpCarId: number | null,
): CalendarColumnSeason[] {
  if (wpCarId == null) return [];
  return seasonRates.flatMap((s) => {
    if (!(s.carIds ?? []).includes(wpCarId)) return [];
    const fromYear = seasonFromYear({ from: s.fromSeconds, to: s.toSeconds, year: s.year }, day);
    if (fromYear == null) return [];
    const range = seasonDateRange({ from: s.fromSeconds, to: s.toSeconds }, fromYear);
    return [{ diffPercent: Number(s.diffPercent), from: range.start, to: range.end }];
  });
}

/**
 * Datos para la vista Calendario: filas = autos (orden manual, del más caro al
 * más económico), columnas = días, barras = alquileres. Dos modos de ventana:
 * - Rodante (`WIDE_DAYS`, default): `days` columnas alrededor de `from`
 *   (default hoy) — 35% de los días antes, 65% después (`centerOffsetDays`).
 * - Mes específico (`opts.month`, "YYYY-MM"): el mes calendario completo,
 *   del día 1 al último, ignora `from`/`days`. Navegable mes a mes.
 */
export async function getCalendarData(opts?: {
  from?: string;
  days?: number;
  month?: string;
}): Promise<CalendarData> {
  const todayKey = formatDateInput(new Date());
  const todayMonth = todayKey.slice(0, 7);
  const requestedMonth = normalizeMonth(opts?.month);

  let days: number;
  let from: string;
  let windowStart: Date;
  if (requestedMonth) {
    from = `${requestedMonth}-01`;
    days = daysInMonth(requestedMonth);
    windowStart = mendozaWallTimeToUtc(`${from}T00:00`);
  } else {
    days = opts?.days ?? WIDE_DAYS;
    from = normalizeFrom(opts?.from);
    // `from` no es el inicio de la ventana: se retrocede `centerOffsetDays`
    // (35% de los días restantes) para que `from` quede corrido hacia atrás,
    // dejando más columnas para adelante que para atrás.
    const centerDate = mendozaWallTimeToUtc(`${from}T00:00`);
    windowStart = new Date(centerDate.getTime() - centerOffsetDays(days) * DAY_MS);
  }
  const windowEnd = new Date(windowStart.getTime() + days * DAY_MS);

  const windowStartKey = formatDateInput(windowStart);
  const windowEndKey = addDaysToKey(windowStartKey, days);

  const [vehicles, notes, rentals, seasonRates, quotes, rooms, specialDates, blocks] = await Promise.all([
    prisma.vehicle.findMany({
      where: { archivedAt: null },
      // asc pone NULLS LAST en Postgres → los sin orden quedan al final.
      // Trae autos propios Y de terceros juntos (ambos son `Vehicle` desde
      // v78); se separan en `rows`/`thirdPartyRows` más abajo por `ownership`.
      orderBy: [{ sortOrder: "asc" }, { brand: "asc" }, { model: "asc" }, { plate: "asc" }],
      select: {
        id: true,
        plate: true,
        name: true,
        brand: true,
        model: true,
        status: true,
        dailyRate: true,
        wpCarId: true,
        ownership: true,
        ownerName: true,
      },
    }),
    prisma.vehicleNote.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        vehicleId: true,
        text: true,
        createdAt: true,
        createdByName: true,
      },
    }),
    prisma.rental.findMany({
      // Se incluyen las canceladas (se pintan en rojo); el recorte de ventana
      // por fechas evita traer histórico irrelevante.
      where: {
        startAt: { lt: windowEnd },
        endAt: { gt: windowStart },
      },
      select: {
        id: true,
        vehicleId: true,
        clientName: true,
        status: true,
        bookingConfirmed: true,
        bookingReceipts: true,
        startAt: true,
        endAt: true,
        bookingNote: true,
        bookingModel: true,
        bookingPickupPlace: true,
        bookingReturnPlace: true,
        additionalDrivers: true,
        pricing: true,
        bookingTotal: true,
        bookingPaid: true,
        verifiedAt: true,
        verifiedByName: true,
        teamNotes: {
          where: { resolvedAt: null },
          orderBy: { createdAt: "asc" },
          select: { id: true, text: true, createdAt: true, createdByName: true },
        },
      },
      orderBy: { startAt: "asc" },
    }),
    prisma.seasonRate.findMany({
      select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true },
    }),
    prisma.rentalQuote.findMany({
      where: {
        startAt: { lt: windowEnd },
        endAt: { gt: windowStart },
        // Links de reserva: el ya reservado no se dibuja (está la reserva), el
        // vencido solo un día (v172). Los presupuestos de siempre, todos.
        OR: [
          { bookingToken: null },
          { bookedRentalId: null, holdUntil: { gt: new Date(Date.now() - EXPIRED_LINK_VISIBLE_MS) } },
        ],
      },
      select: {
        id: true,
        vehicleId: true,
        startAt: true,
        endAt: true,
        clientName: true,
        note: true,
        estimatedTotal: true,
        pickupPlaceId: true,
        pickupPlaceName: true,
        returnPlaceId: true,
        returnPlaceName: true,
        deliveryFee: true,
        createdById: true,
        createdByName: true,
        conversationId: true,
        conversation: { select: { phoneE164: true, customer: { select: { name: true } } } },
        bookingToken: true,
        holdUntil: true,
        bookedRentalId: true,
        isTest: true,
        linkOpenedAt: true,
      },
      orderBy: { startAt: "asc" },
    }),
    prisma.room.findMany({
      where: { archivedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        bookings: {
          // Las canceladas no se dibujan (una cancelación en Airbnb/Booking libera las fechas).
          where: {
            status: "confirmed",
            startDate: { lt: keyToDate(windowEndKey) },
            endDate: { gt: keyToDate(windowStartKey) },
          },
          orderBy: { startDate: "asc" },
          include: BOOKING_PAYMENTS_COUNT,
        },
      },
    }),
    getSpecialDatesMap(windowStartKey, windowEndKey),
    prisma.vehicleBlock.findMany({
      where: { releasedAt: null, startAt: { lt: windowEnd }, endAt: { gt: windowStart } },
      select: {
        id: true,
        vehicleId: true,
        startAt: true,
        endAt: true,
        reason: true,
        createdByName: true,
        createdAt: true,
        webStatus: true,
        webError: true,
        wpOrderId: true,
      },
      orderBy: { startAt: "asc" },
    }),
  ]);
  const seasonRows: SeasonRateRow[] = seasonRates.map((s) => ({
    fromSeconds: s.fromSeconds,
    toSeconds: s.toSeconds,
    year: s.year,
    diffPercent: Number(s.diffPercent),
    carIds: s.carIds,
  }));

  // Columnas de día.
  const columns: CalendarColumn[] = [];
  let lastMonth = "";
  for (let i = 0; i < days; i++) {
    const dayDate = new Date(windowStart.getTime() + i * DAY_MS);
    const key = formatDateInput(dayDate);
    const weekday = WEEKDAY_FMT.format(dayDate).replace(".", "");
    const monthKey = key.slice(0, 7);
    const monthLabel = monthKey !== lastMonth ? MONTH_FMT.format(dayDate).replace(".", "") : null;
    lastMonth = monthKey;
    const dow = new Date(dayDate).getUTCDay(); // sólo para fin de semana aprox.
    columns.push({
      key,
      day: Number(key.slice(8, 10)),
      weekday,
      monthLabel,
      isToday: key === todayKey,
      isWeekend: weekday === "sáb" || weekday === "dom" || dow === 0 || dow === 6,
      seasons: seasonsForDay(seasonRows, dayDate),
      special: specialDates.get(key) ? { label: specialDates.get(key)!.label } : null,
    });
  }

  // Notas sin resolver por vehículo.
  const notesByVehicle = new Map<string, CalendarNote[]>();
  for (const n of notes) {
    const list = notesByVehicle.get(n.vehicleId) ?? [];
    list.push({ id: n.id, text: n.text, authorName: n.createdByName, createdAt: n.createdAt });
    notesByVehicle.set(n.vehicleId, list);
  }

  // Barras por vehículo.
  const barsByVehicle = new Map<string, CalendarBar[]>();
  const unassigned: CalendarRow[] = [];
  for (const r of rentals as RentalRow[]) {
    const bar = toBar(r, windowStart, days);
    if (!bar) continue;
    if (r.vehicleId) {
      const list = barsByVehicle.get(r.vehicleId) ?? [];
      list.push(bar);
      barsByVehicle.set(r.vehicleId, list);
    } else {
      // Una fila por reserva sin unidad, para que no se pisen entre sí.
      unassigned.push({
        id: r.id,
        plate: null,
        name: null,
        model: null,
        dailyRate: null,
        wpCarId: null,
        ownerName: null,
        label: bar.bookingModel ? `${bar.bookingModel} · sin unidad` : "Sin unidad asignada",
        outOfService: false,
        bars: [bar],
        blocks: [],
        laneCount: 1,
        activeNotes: [],
        quotes: [],
        quoteLaneCount: 0,
        todaySeasons: [],
        seasonsByDay: columns.map(() => []),
      });
    }
  }

  // Presupuestos por vehículo (siempre tienen vehicleId, no hay "sin unidad").
  const quotesByVehicle = new Map<string, CalendarQuoteBar[]>();
  for (const q of quotes as QuoteRow[]) {
    const quoteBar = toQuoteBar(q, windowStart, days);
    if (!quoteBar) continue;
    const list = quotesByVehicle.get(q.vehicleId) ?? [];
    list.push(quoteBar);
    quotesByVehicle.set(q.vehicleId, list);
  }

  const blocksByVehicle = new Map<string, CalendarBlockBar[]>();
  for (const b of blocks) {
    const blockBar = toBlockBar(b, windowStart, days);
    if (!blockBar) continue;
    const list = blocksByVehicle.get(b.vehicleId) ?? [];
    list.push(blockBar);
    blocksByVehicle.set(b.vehicleId, list);
  }

  // Filas de autos: propios y de terceros son ambos `Vehicle`/`Rental` desde
  // v78 (mismo contrato, acta y firma) — se construyen igual y recién al
  // final se separan por `ownership` en dos grupos del Calendario (propios
  // arriba, terceros en su propia sección antes de Habitaciones).
  const rows: CalendarRow[] = [];
  const thirdPartyRows: CalendarRow[] = [];
  for (const v of vehicles) {
    const { bars, blocks: blockBars, laneCount } = laneBarsAndBlocks(
      barsByVehicle.get(v.id) ?? [],
      blocksByVehicle.get(v.id) ?? [],
    );
    const { bars: quoteBars, laneCount: quoteLaneCount } = assignLanes(quotesByVehicle.get(v.id) ?? []);
    const seasonsByDay = columns.map((c) =>
      seasonsForDayAndCar(seasonRows, mendozaWallTimeToUtc(`${c.key}T00:00`), v.wpCarId),
    );
    const row: CalendarRow = {
      id: v.id,
      plate: v.plate,
      name: v.name,
      model: v.model,
      dailyRate: v.dailyRate == null ? null : Number(v.dailyRate),
      wpCarId: v.wpCarId,
      ownerName: v.ownership === "third_party" ? v.ownerName : null,
      label: `${v.brand} ${v.model}`,
      outOfService: v.status === "out_of_service",
      bars,
      blocks: blockBars,
      laneCount,
      activeNotes: notesByVehicle.get(v.id) ?? [],
      quotes: quoteBars,
      quoteLaneCount,
      todaySeasons: seasonsForDayAndCar(seasonRows, new Date(), v.wpCarId),
      seasonsByDay,
    };
    (v.ownership === "third_party" ? thirdPartyRows : rows).push(row);
  }

  // Cobrado por estadía (ingresos de Caja vinculados), expresado en la moneda
  // del total: un cobro en la otra moneda se convierte (ver `roomPaidTotal`).
  const roomBookingIds = rooms.flatMap((r) => r.bookings.map((b) => b.id));
  const [roomPaymentRows, usdHistory] = roomBookingIds.length
    ? await Promise.all([
        prisma.cashMovement.findMany({
          where: { roomBookingId: { in: roomBookingIds }, type: "income", isGuarantee: false, deletedAt: null },
          select: { roomBookingId: true, amount: true, currency: true, exchangeRate: true, createdAt: true },
        }),
        getUsdRateHistory(),
      ])
    : [[], []];
  const paymentsByBooking = new Map<string, RoomPaymentForBalance[]>();
  for (const p of roomPaymentRows) {
    if (!p.roomBookingId) continue;
    const list = paymentsByBooking.get(p.roomBookingId) ?? [];
    list.push({
      amount: Number(p.amount),
      currency: p.currency,
      exchangeRate: p.exchangeRate == null ? null : Number(p.exchangeRate),
      createdAt: p.createdAt,
    });
    paymentsByBooking.set(p.roomBookingId, list);
  }

  const roomRows: RoomCalendarRow[] = rooms.map((room) => {
    const views = toBookingViews(room.bookings).filter((v) => !v.mirrored && countsAsOccupancy(v));
    const bars: Omit<RoomCalendarBar, "lane">[] = [];
    for (const v of views) {
      const g = roomBarGeometry(v.startDate, v.endDate, windowStartKey, days);
      if (!g) continue;
      bars.push({
        bookingId: v.id,
        roomId: room.id,
        startIndex: g.startHalf,
        span: g.endHalf - g.startHalf,
        clippedStart: g.clippedStart,
        clippedEnd: g.clippedEnd,
        guest: bookingGuestLabel(v),
        source: v.source,
        isBlock: v.isBlock,
        startDate: v.startDate,
        endDate: v.endDate,
        nights: nightsBetween(v.startDate, v.endDate),
        notes: v.notes?.trim() || null,
        externalLabel: v.externalLabel,
        totalAmount: v.totalAmount,
        currency: v.currency,
        paid: roomPaidTotal(paymentsByBooking.get(v.id) ?? [], v.currency, usdHistory).paid,
      });
    }
    const { bars: laned, laneCount } = assignLanes(bars);
    return {
      id: room.id,
      name: room.name,
      nightlyRate: room.nightlyRate == null ? null : Number(room.nightlyRate),
      checkInTime: room.checkInTime,
      checkOutTime: room.checkOutTime,
      bars: laned,
      laneCount,
    };
  });

  return {
    columns,
    rows,
    thirdPartyRows,
    roomRows,
    unassigned,
    from,
    prevFrom: addDays(from, -days),
    nextFrom: addDays(from, days),
    todayFrom: todayKey,
    days,
    month: requestedMonth,
    prevMonth: shiftMonth(requestedMonth ?? todayMonth, -1),
    nextMonth: shiftMonth(requestedMonth ?? todayMonth, 1),
    todayMonth,
  };
}
