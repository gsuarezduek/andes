import "server-only";
import { roomInventoryItems } from "./check-in";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { dateToKey, rangesOverlap } from "./dates";
import { findMirroredIds } from "./mirrors";
import { roomSourceLabels } from "./feed-url";

export type RoomBookingView = {
  id: string;
  roomId: string;
  source: "airbnb" | "booking" | "other" | "manual";
  startDate: string;
  endDate: string;
  guestName: string | null;
  externalLabel: string | null;
  externalDescription: string | null;
  isBlock: boolean;
  status: "confirmed" | "cancelled";
  notes: string | null;
  totalAmount: number;
  currency: "ars" | "usd";
  createdAt: Date;
  /** Otra reserva con las mismas fechas ya la representa (ver `findMirroredIds`). */
  mirrored: boolean;
};

type RawBooking = {
  id: string;
  roomId: string;
  source: RoomBookingView["source"];
  startDate: Date;
  endDate: Date;
  guestName: string | null;
  externalLabel: string | null;
  externalDescription: string | null;
  isBlock: boolean;
  status: "confirmed" | "cancelled";
  notes: string | null;
  totalAmount: unknown;
  currency: "ars" | "usd";
  createdAt: Date;
  /** Cobros (no borrados) vinculados: sumar `include: BOOKING_PAYMENTS_COUNT` a la consulta. */
  _count?: { cashMovements: number };
};

/**
 * Cuenta de cobros de una estadía, para saber si tiene datos cargados por el
 * equipo (ver `claimed` en `findMirroredIds`). Va en el `include` de toda
 * consulta de estadías que pase por `toBookingViews`.
 */
export const BOOKING_PAYMENTS_COUNT = {
  _count: { select: { cashMovements: { where: { deletedAt: null } } } },
} as const;

/** ¿Alguien del equipo cargó algo en esta estadía? Entonces nunca se oculta como espejo. */
export function isClaimedBooking(b: RawBooking): boolean {
  return (
    b.source === "manual" ||
    !!b.guestName?.trim() ||
    !!b.notes?.trim() ||
    Number(b.totalAmount) > 0 ||
    (b._count?.cashMovements ?? 0) > 0
  );
}

/** Pasa las filas de Prisma a la vista, marcando las que son espejo de otra. */
export function toBookingViews(rows: RawBooking[]): RoomBookingView[] {
  const views = rows.map((b) => ({
    id: b.id,
    roomId: b.roomId,
    source: b.source,
    startDate: dateToKey(b.startDate),
    endDate: dateToKey(b.endDate),
    guestName: b.guestName,
    externalLabel: b.externalLabel,
    externalDescription: b.externalDescription,
    isBlock: b.isBlock,
    status: b.status,
    notes: b.notes,
    totalAmount: Number(b.totalAmount),
    currency: b.currency,
    createdAt: b.createdAt,
    mirrored: false,
  }));
  const claimedIds = new Set(rows.filter(isClaimedBooking).map((b) => b.id));
  const hidden = findMirroredIds(views.map((v) => ({ ...v, claimed: claimedIds.has(v.id) })));
  return views.map((v) => ({ ...v, mirrored: hidden.has(v.id) }));
}

export type RoomListItem = {
  id: string;
  name: string;
  capacity: number | null;
  nightlyRate: number | null;
  archived: boolean;
  feedCount: number;
  lastSyncAt: Date | null;
  lastSyncFailed: boolean;
  /** Próxima entrada (o la estadía en curso), para el listado. */
  current: { guest: string; startDate: string; endDate: string; inHouse: boolean } | null;
};

/** Rótulos genéricos que ponen Airbnb/Booking en vez de un nombre ("Reserved", "CLOSED - Not available"). */
const GENERIC_LABEL = /^(reserved|reservad[ao]|closed\b.*|.*not available.*)$/i;

/**
 * Cómo se nombra una estadía. Las que llegan de Airbnb/Booking llevan la
 * plataforma adelante ("Booking: Sofía Müller"); sin nombre cargado,
 * "Booking: sin nombre" (el iCal casi nunca trae el nombre del huésped: se
 * completa a mano en la reserva). Si el iCal sí trae un rótulo propio, se usa
 * ese. Una reserva directa va solo con el nombre.
 */
export function bookingGuestLabel(b: Pick<RoomBookingView, "guestName" | "externalLabel" | "isBlock" | "source">): string {
  const name = b.guestName?.trim();
  if (b.source === "manual") return name || (b.isBlock ? "Bloqueado" : "Reserva directa");
  if (!name && b.isBlock) return "Bloqueado";
  const label = b.externalLabel?.trim();
  const who = name || (label && !GENERIC_LABEL.test(label) ? label : "sin nombre");
  return b.source === "other" ? (name || label || "Reserva sin nombre") : `${roomSourceLabels[b.source]}: ${who}`;
}

/**
 * ¿Esta fila representa que alguien ocupa (o va a ocupar) la habitación? Un
 * bloqueo que llega por sync (Airbnb/Booking/otro) nunca lo es — solo dice que
 * esa plataforma no deja reservar ahí (ej. la política "reservar con 1 día de
 * anticipación" de Airbnb bloquea "hoy" todos los días, para siempre, sin que
 * haya ningún huésped real). Un bloqueo cargado a mano en Andes (`source:
 * "manual"`) sí cuenta, porque ahí lo decidió alguien del equipo a propósito.
 */
export function countsAsOccupancy(b: Pick<RoomBookingView, "isBlock" | "source">): boolean {
  return !b.isBlock || b.source === "manual";
}

/**
 * Otras estadías de la misma habitación que se pisan con este rango. Que dos
 * se solapen **no es un error y no se impide**: el huésped se fue más temprano
 * y se vendió la noche de nuevo, alguien cambia de habitación a mitad de la
 * estadía, o se anota a mano una directa mientras la plataforma todavía tiene
 * la vieja. Solo se avisa, y en el Calendario las dos barras van en carriles
 * distintos (igual que dos alquileres del mismo auto).
 *
 * No cuentan los espejos de otro canal (`mirrored`: otra fila ya representa esa
 * misma estadía) ni los bloqueos que llegan por sync (`countsAsOccupancy`): el
 * de "hoy" de Airbnb se pisa con cualquier reserva que empiece hoy y no
 * representa a nadie.
 */
export function overlappingBookings<T extends RoomBookingView>(
  bookings: T[],
  range: { startDate: string; endDate: string; id?: string },
): T[] {
  return bookings.filter(
    (b) =>
      b.id !== range.id &&
      b.status === "confirmed" &&
      !b.mirrored &&
      countsAsOccupancy(b) &&
      rangesOverlap(range.startDate, range.endDate, b.startDate, b.endDate),
  );
}

export async function listRooms(opts: { archived: boolean }): Promise<RoomListItem[]> {
  const todayKey = formatDateInput(new Date());
  const rooms = await prisma.room.findMany({
    where: { archivedAt: opts.archived ? { not: null } : null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      feeds: { select: { lastSyncAt: true, lastSyncOk: true, active: true } },
      bookings: {
        where: { status: "confirmed", endDate: { gte: new Date(`${todayKey}T00:00:00.000Z`) } },
        orderBy: { startDate: "asc" },
        include: BOOKING_PAYMENTS_COUNT,
      },
    },
  });
  return rooms.map((r) => {
    const views = toBookingViews(r.bookings).filter((b) => !b.mirrored && countsAsOccupancy(b));
    const next = views[0];
    const syncTimes = r.feeds.map((f) => f.lastSyncAt).filter((d): d is Date => d != null);
    return {
      id: r.id,
      name: r.name,
      capacity: r.capacity,
      nightlyRate: r.nightlyRate == null ? null : Number(r.nightlyRate),
      archived: r.archivedAt != null,
      feedCount: r.feeds.length,
      lastSyncAt: syncTimes.length ? new Date(Math.max(...syncTimes.map((d) => d.getTime()))) : null,
      lastSyncFailed: r.feeds.some((f) => f.active && f.lastSyncOk === false),
      current: next
        ? {
            guest: bookingGuestLabel(next),
            startDate: next.startDate,
            endDate: next.endDate,
            inHouse: next.startDate <= todayKey,
          }
        : null,
    };
  });
}

export async function getRoomDetail(id: string) {
  const room = await prisma.room.findUnique({
    where: { id },
    include: {
      feeds: { orderBy: { createdAt: "asc" } },
      bookings: { orderBy: { startDate: "desc" }, include: BOOKING_PAYMENTS_COUNT },
    },
  });
  if (!room) return null;
  return {
    room: {
      id: room.id,
      name: room.name,
      description: room.description,
      capacity: room.capacity,
      nightlyRate: room.nightlyRate == null ? null : Number(room.nightlyRate),
      checkInTime: room.checkInTime,
      checkOutTime: room.checkOutTime,
      address: room.address,
      inventoryItems: roomInventoryItems(room.inventoryItems),
      notes: room.notes,
      sortOrder: room.sortOrder,
      archived: room.archivedAt != null,
    },
    feeds: room.feeds.map((f) => ({
      id: f.id,
      source: f.source,
      url: f.url,
      active: f.active,
      lastSyncAt: f.lastSyncAt,
      lastSyncOk: f.lastSyncOk,
      lastSyncMessage: f.lastSyncMessage,
    })),
    bookings: toBookingViews(room.bookings),
  };
}

export async function getBookingDetail(roomId: string, bookingId: string) {
  const booking = await prisma.roomBooking.findFirst({
    where: { id: bookingId, roomId },
    include: {
      room: { select: { id: true, name: true, checkInTime: true, checkOutTime: true, nightlyRate: true } },
      cashMovements: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } },
      verifications: { orderBy: { createdAt: "desc" } },
      checkIn: {
        select: {
          id: true,
          createdAt: true,
          userName: true,
          guestName: true,
          guestEmail: true,
          pdfGeneratedAt: true,
          clientEmailStatus: true,
          clientEmailError: true,
          adminEmailStatus: true,
          adminEmailError: true,
        },
      },
    },
  });
  if (!booking) return null;
  // ¿Otra reserva con las mismas fechas la representa? (para avisarlo en el
  // detalle). La misma lista sirve para las que se pisan sin ser la misma.
  const siblings = await prisma.roomBooking.findMany({
    where: { roomId, status: "confirmed" },
    include: BOOKING_PAYMENTS_COUNT,
  });
  const views = toBookingViews(siblings);
  const view = views.find((v) => v.id === booking.id);
  const overlaps = overlappingBookings(views, {
    id: booking.id,
    startDate: dateToKey(booking.startDate),
    endDate: dateToKey(booking.endDate),
  });
  return {
    booking: toBookingViews([booking])[0]!,
    mirrored: view?.mirrored ?? false,
    overlaps: overlaps.map((o) => ({
      id: o.id,
      label: bookingGuestLabel(o),
      startDate: o.startDate,
      endDate: o.endDate,
    })),
    verifiedAt: booking.verifiedAt,
    verifiedByName: booking.verifiedByName,
    verifications: booking.verifications,
    cancelledManually: booking.cancelledManuallyAt
      ? { at: booking.cancelledManuallyAt, byName: booking.cancelledManuallyByName }
      : null,
    datesEdited: booking.datesEditedAt
      ? {
          at: booking.datesEditedAt,
          byName: booking.datesEditedByName,
          originalStartDate: booking.originalStartDate ? dateToKey(booking.originalStartDate) : null,
          originalEndDate: booking.originalEndDate ? dateToKey(booking.originalEndDate) : null,
        }
      : null,
    room: {
      id: booking.room.id,
      name: booking.room.name,
      checkInTime: booking.room.checkInTime,
      checkOutTime: booking.room.checkOutTime,
      nightlyRate: booking.room.nightlyRate == null ? null : Number(booking.room.nightlyRate),
    },
    createdByName: booking.createdByName,
    checkIn: booking.checkIn,
    // Garantías tomadas (en el ingreso o a mano): no son cobros, no restan del saldo.
    guarantees: booking.cashMovements
      .filter((m) => m.type === "income" && m.isGuarantee)
      .map((m) => ({
        id: m.id,
        amount: Number(m.amount),
        currency: m.currency,
        paymentMethodName: m.paymentMethodName,
        resolvedAt: m.guaranteeResolvedAt,
        createdAt: m.createdAt,
      })),
    payments: booking.cashMovements
      .filter((m) => m.type === "income" && !m.isGuarantee)
      .map((m) => ({
        id: m.id,
        description: m.description,
        amount: Number(m.amount),
        currency: m.currency,
        exchangeRate: m.exchangeRate == null ? null : Number(m.exchangeRate),
        paymentMethodName: m.paymentMethodName,
        createdByName: m.createdByName,
        createdAt: m.createdAt,
      })),
  };
}
