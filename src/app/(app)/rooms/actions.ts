"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { hasAdminAccess } from "@/lib/user-permissions";
import { syncCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { validateFeedUrl, FEED_SOURCES, roomSourceLabels } from "@/lib/rooms/feed-url";
import { syncRoomFeed } from "@/lib/rooms/sync";
import { canCorrectImportedDates, dateToKey, isDateKey, keyToDate, nightsBetween } from "@/lib/rooms/dates";
import { formatDateInput } from "@/lib/datetime";
import { bookingGuestLabel } from "@/lib/rooms/queries";
import { paymentSchema } from "@/lib/payment-schema";
import { paymentsToCashMovements } from "@/lib/cash";
import { autoUnverifyRoomBooking } from "@/lib/room-booking-verification-server";
import { Prisma } from "@prisma/client";
import { isDefaultInventory, parseInventoryText } from "@/lib/rooms/check-in";

export type FormState = { error?: string; ok?: string };

const optionalStr = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null),
  z.string().nullable(),
);
const optionalInt = z.preprocess(
  (v) => (v === "" || v == null ? null : Number(v)),
  z.number({ error: "Debe ser un número" }).int().positive().nullable(),
);
const optionalMoney = z.preprocess(
  (v) => (v === "" || v == null ? null : Number(v)),
  z.number({ error: "Debe ser un número" }).nonnegative().nullable(),
);
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horario inválido (HH:MM)");

const roomSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(80),
  description: optionalStr,
  capacity: optionalInt,
  nightlyRate: optionalMoney,
  checkInTime: timeStr,
  checkOutTime: timeStr,
  sortOrder: optionalInt,
  notes: optionalStr,
  address: optionalStr.pipe(z.string().max(200, "La dirección es demasiado larga").nullable()),
  inventoryItems: z.string().transform((text) => {
    const items = parseInventoryText(text);
    // La lista por defecto (o vacía) se guarda como null: sigue a la del sistema.
    return items.length === 0 || isDefaultInventory(items) ? Prisma.DbNull : items;
  }),
});

function parseRoom(formData: FormData) {
  return roomSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    capacity: formData.get("capacity"),
    nightlyRate: formData.get("nightlyRate"),
    checkInTime: formData.get("checkInTime") || "14:00",
    checkOutTime: formData.get("checkOutTime") || "10:00",
    sortOrder: formData.get("sortOrder"),
    notes: formData.get("notes"),
    address: formData.get("address"),
    inventoryItems: String(formData.get("inventoryItems") ?? ""),
  });
}

export async function createRoom(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = parseRoom(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const room = await prisma.room.create({ data: parsed.data });
  revalidatePath("/rooms");
  revalidatePath("/calendar");
  redirect(`/rooms/${room.id}`);
}

export async function updateRoom(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = parseRoom(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  await prisma.room.update({ where: { id }, data: parsed.data });
  revalidatePath("/rooms");
  revalidatePath(`/rooms/${id}`);
  revalidatePath("/calendar");
  redirect(`/rooms/${id}`);
}

/** Archivar saca la habitación del calendario y del sync, sin borrar el histórico. */
export async function setRoomArchived(id: string, archived: boolean): Promise<void> {
  await requireAdmin();
  await prisma.room.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
  revalidatePath("/rooms");
  revalidatePath(`/rooms/${id}`);
  revalidatePath("/calendar");
}

// ---------------------------------------------------------------------------
// Calendarios iCal (Airbnb / Booking)
// ---------------------------------------------------------------------------

export async function addFeed(roomId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const source = z.enum(FEED_SOURCES).safeParse(formData.get("source"));
  if (!source.success) return { error: "Elegí de dónde viene el calendario." };
  const url = validateFeedUrl(String(formData.get("url") ?? ""));
  if (!url.ok) return { error: url.error };

  const dup = await prisma.roomCalendarFeed.findFirst({ where: { roomId, url: url.url } });
  if (dup) return { error: "Ese calendario ya está cargado en esta habitación." };

  const feed = await prisma.roomCalendarFeed.create({ data: { roomId, source: source.data, url: url.url } });
  // Primera lectura al toque, para ver enseguida si el link funciona.
  const result = await syncRoomFeed(feed.id);
  revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/calendar");
  if (!result.ok) {
    return { error: `El calendario se guardó pero no se pudo leer: ${result.message}` };
  }
  return { ok: `${roomSourceLabels[source.data]} conectado — ${result.message}` };
}

/**
 * Quita un calendario. Las reservas que importó y no tienen cobros se borran
 * (ya no hay quien las mantenga al día); las que tienen cobros de Caja se
 * conservan, desligadas del feed.
 */
export async function removeFeed(feedId: string): Promise<void> {
  await requireAdmin();
  const feed = await prisma.roomCalendarFeed.findUnique({ where: { id: feedId }, select: { roomId: true } });
  if (!feed) return;
  await prisma.$transaction(async (tx) => {
    // Nunca se borra una estadía con cobros o con una ficha de ingreso firmada.
    await tx.roomBooking.deleteMany({ where: { feedId, cashMovements: { none: {} }, checkIn: { is: null } } });
    await tx.roomBooking.updateMany({ where: { feedId }, data: { feedId: null } });
    await tx.roomCalendarFeed.delete({ where: { id: feedId } });
  });
  revalidatePath(`/rooms/${feed.roomId}`);
  revalidatePath("/calendar");
}

/** "Sincronizar ahora" de una habitación (cualquier usuario, como el sync de VikRentCar). */
export async function syncRoomNow(roomId: string): Promise<void> {
  await requireUser();
  const feeds = await prisma.roomCalendarFeed.findMany({ where: { roomId, active: true }, select: { id: true } });
  for (const f of feeds) await syncRoomFeed(f.id);
  revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/calendar");
}

// ---------------------------------------------------------------------------
// Reservas manuales (directas, o para anotar a mano lo que no viene por iCal)
//
// Que dos estadías de la misma habitación se pisen NO se valida ni se impide:
// el huésped se fue más temprano y se vendió la noche de nuevo, alguien cambia
// de habitación a mitad de la estadía, o se anota la directa mientras la
// plataforma todavía tiene la vieja. El Calendario dibuja las dos en carriles
// distintos (igual que dos alquileres del mismo auto) y la ficha de la reserva
// avisa con cuál se pisa (`overlappingBookings`).
// ---------------------------------------------------------------------------

const bookingSchema = z.object({
  startDate: z.string().refine(isDateKey, "Fecha de entrada inválida"),
  endDate: z.string().refine(isDateKey, "Fecha de salida inválida"),
  guestName: optionalStr,
  notes: optionalStr,
  totalAmount: optionalMoney,
  currency: z.enum(["ars", "usd"]).default("ars"),
  isBlock: z.boolean().default(false),
});

function parseBooking(formData: FormData) {
  return bookingSchema.safeParse({
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
    guestName: formData.get("guestName"),
    notes: formData.get("notes"),
    totalAmount: formData.get("totalAmount"),
    currency: formData.get("currency") || undefined,
    isBlock: formData.get("isBlock") === "on",
  });
}

function checkRange(start: string, end: string): string | null {
  if (end <= start) return "La salida tiene que ser posterior a la entrada.";
  if (nightsBetween(start, end) > 365) return "La estadía no puede superar 365 noches.";
  return null;
}

export async function createManualBooking(roomId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseBooking(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const d = parsed.data;
  const rangeError = checkRange(d.startDate, d.endDate);
  if (rangeError) return { error: rangeError };

  const booking = await prisma.roomBooking.create({
    data: {
      roomId,
      source: "manual",
      startDate: keyToDate(d.startDate),
      endDate: keyToDate(d.endDate),
      guestName: d.guestName,
      notes: d.notes,
      totalAmount: d.totalAmount ?? 0,
      currency: d.currency,
      isBlock: d.isBlock,
      createdById: user.id,
      createdByName: displayName(user),
    },
  });
  revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/calendar");
  redirect(`/rooms/${roomId}/bookings/${booking.id}`);
}

/**
 * Edita una reserva. En las importadas por iCal, el estado lo manda el
 * calendario de origen, y las fechas también hasta el día de entrada: desde
 * ahí se pueden corregir (el iCal de Booking a veces suma noches de más) y el
 * sync ya no las toca.
 */
export async function updateBooking(bookingId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const existing = await prisma.roomBooking.findUnique({ where: { id: bookingId } });
  if (!existing) return { error: "La reserva no existe." };
  const parsed = parseBooking(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const d = parsed.data;

  const data: Record<string, unknown> = {
    guestName: d.guestName,
    notes: d.notes,
    totalAmount: d.totalAmount ?? 0,
    currency: d.currency,
  };
  if (existing.source === "manual") {
    const rangeError = checkRange(d.startDate, d.endDate);
    if (rangeError) return { error: rangeError };
    data.startDate = keyToDate(d.startDate);
    data.endDate = keyToDate(d.endDate);
    data.isBlock = d.isBlock;
  } else {
    // Importada: fechas corregibles solo desde el día de entrada (ver
    // `canCorrectImportedDates`). Corregidas una vez, el sync no las vuelve a tocar.
    const startKey = dateToKey(existing.startDate);
    const endKey = dateToKey(existing.endDate);
    if (d.startDate !== startKey || d.endDate !== endKey) {
      const todayKey = formatDateInput(new Date());
      if (!canCorrectImportedDates(startKey, todayKey)) {
        return { error: "Las fechas de una estadía de Airbnb/Booking se corrigen recién desde el día de entrada." };
      }
      if (!canCorrectImportedDates(d.startDate, todayKey)) {
        return { error: "La entrada corregida no puede quedar en el futuro." };
      }
      const rangeError = checkRange(d.startDate, d.endDate);
      if (rangeError) return { error: rangeError };
      data.startDate = keyToDate(d.startDate);
      data.endDate = keyToDate(d.endDate);
      data.datesEditedAt = new Date();
      data.datesEditedByName = displayName(user);
      if (!existing.originalStartDate) {
        data.originalStartDate = existing.startDate;
        data.originalEndDate = existing.endDate;
      }
    }
  }
  const amountChanged = Number(existing.totalAmount) !== (d.totalAmount ?? 0) || existing.currency !== d.currency;
  await prisma.$transaction(async (tx) => {
    await tx.roomBooking.update({ where: { id: bookingId }, data });
    if (amountChanged) await autoUnverifyRoomBooking(tx, bookingId, "Se editó el total de la reserva.");
  });
  revalidatePath(`/rooms/${existing.roomId}`);
  revalidatePath(`/rooms/${existing.roomId}/bookings/${bookingId}`);
  revalidatePath("/calendar");
  return { ok: "Guardado." };
}

/** Cancela / restaura una reserva MANUAL (las importadas se cancelan en Airbnb/Booking). */
export async function setManualBookingCancelled(bookingId: string, cancelled: boolean): Promise<void> {
  await requireUser();
  const b = await prisma.roomBooking.findUnique({ where: { id: bookingId } });
  if (!b || b.source !== "manual") return;
  await prisma.roomBooking.update({
    where: { id: bookingId },
    data: { status: cancelled ? "cancelled" : "confirmed", cancelledAt: cancelled ? new Date() : null },
  });
  revalidatePath(`/rooms/${b.roomId}`);
  revalidatePath(`/rooms/${b.roomId}/bookings/${bookingId}`);
  revalidatePath("/calendar");
}

/**
 * Cancela / restaura a mano una estadía IMPORTADA (Airbnb/Booking). Para lo
 * que el sync no detecta: desde el día de entrada la plataforma saca la
 * estadía del iCal aunque el huésped esté alojado, así que una cancelación de
 * último momento o un no-show quedaban como confirmados (v182). Solo admins.
 * Restaurar solo deshace una cancelación hecha a mano: la que vino del
 * calendario la sigue mandando el sync.
 */
export async function setImportedBookingCancelled(bookingId: string, cancelled: boolean): Promise<FormState> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "Solo un administrador puede cancelar una estadía de Airbnb/Booking." };
  const b = await prisma.roomBooking.findUnique({ where: { id: bookingId } });
  if (!b) return { error: "La reserva no existe." };
  if (b.source === "manual") return { error: "Esta reserva se cancela con el botón de reservas manuales." };
  if (cancelled) {
    if (b.status === "cancelled") return { error: "La estadía ya está cancelada." };
    await prisma.roomBooking.update({
      where: { id: bookingId },
      data: {
        status: "cancelled",
        cancelledAt: new Date(),
        cancelledManuallyAt: new Date(),
        cancelledManuallyByName: displayName(user),
      },
    });
  } else {
    if (!b.cancelledManuallyAt) return { error: "Esta cancelación vino del calendario; no se restaura desde acá." };
    await prisma.roomBooking.update({
      where: { id: bookingId },
      data: { status: "confirmed", cancelledAt: null, cancelledManuallyAt: null, cancelledManuallyByName: null },
    });
  }
  revalidatePath(`/rooms/${b.roomId}`);
  revalidatePath(`/rooms/${b.roomId}/bookings/${bookingId}`);
  revalidatePath("/calendar");
  revalidatePath("/rooms");
  return { ok: cancelled ? "Estadía cancelada." : "Estadía restaurada." };
}

// ---------------------------------------------------------------------------
// Cobros (van a Caja)
// ---------------------------------------------------------------------------

/**
 * Registra un cobro de una estadía como un ingreso de Caja vinculado a la
 * reserva. Sirve para efectivo cobrado en mano y para lo que Airbnb/Booking
 * acreditan en una cuenta (que se elige como medio de pago, ej. "Airbnb").
 *
 * Mismo mecanismo que `addRentalPayment` (payment-actions.ts): el cliente
 * arma el pago con `buildPayment` (ya con el recargo del medio de pago
 * aplicado, ej. +6% con tarjeta — antes esto no pasaba acá, el monto se
 * cargaba tal cual sin el recargo) y el servidor solo valida y persiste, sin
 * recalcular el monto.
 */
export async function addRoomPayment(bookingId: string, input: unknown, detail?: string): Promise<void> {
  const user = await requireUser();
  const payment = paymentSchema.parse(input);
  if (payment.amount <= 0) throw new Error("El importe tiene que ser mayor a cero.");

  const booking = await prisma.roomBooking.findUnique({ where: { id: bookingId }, include: { room: true } });
  if (!booking) throw new Error("La reserva no existe.");

  if (payment.methodId) {
    const method = await prisma.paymentMethod.findUnique({ where: { id: payment.methodId } });
    if (!method) throw new Error("Medio de pago inválido.");
    if (method.requiresNote && !payment.note) throw new Error("Este medio de pago requiere indicar a dónde fue.");
  }

  const roomLabel = /^habitaci[oó]n/i.test(booking.room.name) ? booking.room.name : `Habitación ${booking.room.name}`;
  const description = `${roomLabel} — ${bookingGuestLabel(booking)}${detail ? ` · ${detail}` : ""}`;

  await prisma.$transaction(async (tx) => {
    const created = await tx.cashMovement.create({
      data: paymentsToCashMovements([payment], {
        roomBookingId: booking.id,
        createdById: user.id,
        createdByName: displayName(user),
        description,
      })[0],
    });
    await syncCommission(tx, created.id, { id: user.id, name: displayName(user) });
    await syncAutoInvoice(tx, created.id);
    await autoUnverifyRoomBooking(tx, bookingId, "Se cargó un cobro nuevo.");
  });

  revalidatePath(`/rooms/${booking.roomId}/bookings/${bookingId}`);
  revalidatePath("/caja");
}
