import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUsdRateHistory } from "@/lib/usd-rate-queries";
import { BOOKING_PAYMENTS_COUNT, bookingGuestLabel, countsAsOccupancy, toBookingViews } from "@/lib/rooms/queries";
import { keyToDate, nightsBetween, rangesOverlap } from "@/lib/rooms/dates";
import { roomPaidTotal } from "@/lib/rooms/payments";
import { roomSourceLabels } from "@/lib/rooms/feed-url";
import { addDays, appUrl, assertRange, dayKey, defineTool, when } from "@/lib/api/tool-kit";

/**
 * Habitaciones para agentes (v166): estadías de un rango con lo cobrado, con
 * el mismo criterio que la pantalla (sin los espejos de otro canal ni los
 * bloqueos que llegan por sync, que no son huéspedes).
 */

const MIRROR_MARGIN_DAYS = 30;

const listRoomBookings = defineTool({
  name: "list_room_bookings",
  title: "Estadías de Habitaciones",
  description:
    "Estadías de las habitaciones que se pisan con un rango de días (entrada antes del fin del rango y salida después del inicio). Por estadía: habitación, huésped, canal (Airbnb, Booking, directa), entrada y salida, noches, total, cobrado y saldo en la moneda del total. Sin las canceladas, los duplicados de otro canal ni los bloqueos automáticos de las plataformas, salvo que se pidan.",
  input: z.object({
    from: dayKey("Desde"),
    to: dayKey("Hasta"),
    room_id: z.string().optional().describe("Solo esa habitación (ids en la respuesta)"),
    include_cancelled: z.boolean().default(false),
    include_blocks: z.boolean().default(false).describe("Incluir los bloqueos automáticos de Airbnb/Booking"),
  }),
  async run(args) {
    assertRange(args.from, args.to);
    // Los espejos se detectan por estadías que se pisan en cadena: se trae un
    // margen alrededor del rango para que una vecina de afuera no cambie cuál
    // se oculta, y recién después se recorta al rango pedido.
    const rows = await prisma.roomBooking.findMany({
      where: {
        startDate: { lt: keyToDate(addDays(args.to, 1 + MIRROR_MARGIN_DAYS)) },
        endDate: { gt: keyToDate(addDays(args.from, -MIRROR_MARGIN_DAYS)) },
        ...(args.room_id ? { roomId: args.room_id } : {}),
        ...(args.include_cancelled ? {} : { status: "confirmed" }),
      },
      orderBy: { startDate: "asc" },
      include: { ...BOOKING_PAYMENTS_COUNT, room: { select: { name: true } } },
    });
    // `endDate` es el día de salida: una estadía que sale el primer día del rango no lo ocupa.
    const views = toBookingViews(rows).filter(
      (b) =>
        rangesOverlap(b.startDate, b.endDate, args.from, addDays(args.to, 1)) &&
        !b.mirrored &&
        (args.include_blocks || countsAsOccupancy(b)),
    );
    const ids = views.map((v) => v.id);
    const [payments, usdHistory] = await Promise.all([
      ids.length
        ? prisma.cashMovement.findMany({
            where: { roomBookingId: { in: ids }, deletedAt: null, type: "income", isGuarantee: false },
            select: { roomBookingId: true, amount: true, currency: true, exchangeRate: true, createdAt: true },
          })
        : Promise.resolve([]),
      getUsdRateHistory(),
    ]);
    const roomName = new Map(rows.map((r) => [r.id, r.room.name]));
    return {
      from: args.from,
      to: args.to,
      count: views.length,
      bookings: views.map((b) => {
        const own = payments
          .filter((p) => p.roomBookingId === b.id)
          .map((p) => ({
            amount: Number(p.amount),
            currency: p.currency,
            exchangeRate: p.exchangeRate == null ? null : Number(p.exchangeRate),
            createdAt: p.createdAt,
          }));
        const { paid, unconverted } = roomPaidTotal(own, b.currency, usdHistory);
        return {
          id: b.id,
          room: { id: b.roomId, name: roomName.get(b.id) ?? null },
          guest: bookingGuestLabel(b),
          channel: roomSourceLabels[b.source],
          status: b.status,
          is_block: b.isBlock,
          check_in: b.startDate,
          check_out: b.endDate,
          nights: nightsBetween(b.startDate, b.endDate),
          currency: b.currency,
          total: b.totalAmount,
          paid,
          balance: b.totalAmount > 0 ? Math.max(0, b.totalAmount - paid) : null,
          payments_not_converted: unconverted,
          notes: b.notes,
          created_at: when(b.createdAt),
          url: appUrl(`/rooms/${b.roomId}/bookings/${b.id}`),
        };
      }),
    };
  },
});

export const ROOM_TOOLS = [listRoomBookings];
