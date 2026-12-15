import "server-only";
import { Prisma, type WhatsAppInquiry, type WhatsAppLostReason } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { INQUIRIES_TRACKED_SINCE } from "@/lib/whatsapp/metrics";
import { findWinningRental, planMissingWonInquiries, reservedAt, WON_WINDOW_DAYS } from "@/lib/whatsapp/inquiry-match";
import { fillInquiry, mergeInquiry, type InquiryData } from "@/lib/whatsapp/classification-parse";

export const OPEN_INQUIRY = { wonAt: null, lostAt: null } as const;

export function inquiryData(row: WhatsAppInquiry): InquiryData {
  return {
    startDate: row.startDate ? dateToKey(row.startDate) : null,
    endDate: row.endDate ? dateToKey(row.endDate) : null,
    pickupTime: row.pickupTime,
    returnTime: row.returnTime,
    pickupPlace: row.pickupPlace,
    returnPlace: row.returnPlace,
    passengers: row.passengers,
    carCategory: row.carCategory,
    extras: row.extras,
  };
}

const toRow = (d: InquiryData) => ({
  ...d,
  startDate: d.startDate ? keyToDate(d.startDate) : null,
  endDate: d.endDate ? keyToDate(d.endDate) : null,
});

/**
 * Actualiza la consulta abierta del chat; si no hay, la abre solo con
 * `openIfMissing`. El índice único parcial evita dos abiertas si el cliente
 * manda varios mensajes juntos: la segunda alta falla y no hace nada.
 */
export async function saveInquiry(
  conversationId: string,
  data: InquiryData | null,
  options: { openIfMissing: boolean; openedAt?: Date },
): Promise<void> {
  const open = await prisma.whatsAppInquiry.findFirst({ where: { conversationId, ...OPEN_INQUIRY } });
  if (open) {
    if (data) {
      const merged = (open.editedAt ? fillInquiry : mergeInquiry)(inquiryData(open), data);
      await prisma.whatsAppInquiry.update({ where: { id: open.id }, data: toRow(merged) });
    }
    return;
  }
  if (!options.openIfMissing) return;
  try {
    await prisma.whatsAppInquiry.create({
      data: { conversationId, openedAt: options.openedAt, ...(data ? toRow(data) : {}) },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
  }
}

/** Corrección de una persona: reemplaza los datos tal cual y la IA deja de pisarlos. */
export async function editInquiry(id: string, data: InquiryData): Promise<void> {
  await prisma.whatsAppInquiry.update({ where: { id }, data: { ...toRow(data), editedAt: new Date() } });
}

/** Reservas que cuentan como cierre de una consulta: confirmadas, sin cancelar y que no sean un bloqueo de service. */
const WINNING_RENTAL = {
  bookingConfirmed: true,
  status: { in: ["reserved", "active", "finished"] },
  maintenanceLogs: { none: {} },
} satisfies Prisma.RentalWhereInput;

const RENTAL_MATCH_SELECT = { id: true, createdAt: true, bookingCreatedAt: true, clientPhone: true } as const;

/** Reservas hechas desde `since` (por fecha de carga en VikRentCar o, si no la tiene, de alta en Andes). */
function rentalsReservedSince(since: Date, extra: Prisma.RentalWhereInput = {}) {
  return prisma.rental.findMany({
    where: {
      ...WINNING_RENTAL,
      ...extra,
      OR: [{ bookingCreatedAt: { gte: since } }, { bookingCreatedAt: null, createdAt: { gte: since } }],
    },
    select: RENTAL_MATCH_SELECT,
  });
}

/**
 * Cierra como ganada cada consulta abierta cuyo cliente reservó en los
 * `WON_WINDOW_DAYS` siguientes (reserva vinculada al chat o con su teléfono,
 * ver `findWinningRental`). Una reserva anterior a la consulta no cuenta. La
 * corren el cron, el alta de un alquiler y el vínculo a mano; sin
 * `conversationId`, revisa todas.
 */
export async function closeWonInquiries(conversationId?: string): Promise<number> {
  const open = await prisma.whatsAppInquiry.findMany({
    where: { ...OPEN_INQUIRY, ...(conversationId ? { conversationId } : {}) },
    select: { id: true, openedAt: true, conversation: { select: { phoneE164: true, rentalId: true } } },
  });
  if (open.length === 0) return 0;
  const oldest = new Date(Math.min(...open.map((i) => i.openedAt.getTime())));
  const rentals = await rentalsReservedSince(oldest);
  let closed = 0;
  for (const inquiry of open) {
    const rental = findWinningRental({ openedAt: inquiry.openedAt, ...inquiry.conversation }, rentals);
    if (!rental) continue;
    const { count } = await prisma.whatsAppInquiry.updateMany({
      where: { id: inquiry.id, ...OPEN_INQUIRY },
      data: { wonAt: reservedAt(rental), rentalId: rental.id },
    });
    closed += count;
  }
  return closed;
}

/** Cuánto para atrás mira el cron en cada corrida (lo anterior ya quedó registrado). */
const MISSING_LOOKBACK_DAYS = 60;

/**
 * Registra como consulta ganada cada chat que precedió a una reserva del
 * mismo cliente y no tiene consulta (ver `planMissingWonInquiries`). Sin IA:
 * cruza teléfono y fechas. Va después de `closeWonInquiries` en el cron, así
 * una consulta abierta se cierra en vez de duplicarse.
 */
export async function recordMissingWonInquiries(now = new Date()): Promise<number> {
  const lookback = new Date(now.getTime() - MISSING_LOOKBACK_DAYS * 86_400_000);
  const since = lookback > INQUIRIES_TRACKED_SINCE ? lookback : INQUIRIES_TRACKED_SINCE;
  const rentals = await rentalsReservedSince(since, { whatsAppInquiries: { none: {} } });
  if (rentals.length === 0) return 0;
  const chatsFrom = new Date(since.getTime() - WON_WINDOW_DAYS * 86_400_000);
  const conversations = await prisma.whatsAppConversation.findMany({
    where: {
      lastInboundAt: { gte: chatsFrom },
      // Postulaciones, proveedores y equipo no son consultas. `OR null`: un `notIn` solo descartaría los sin etiqueta.
      OR: [{ category: null }, { category: { notIn: ["job", "vendor", "team"] } }],
    },
    select: { id: true, phoneE164: true, rentalId: true },
  });
  const ids = conversations.map((c) => c.id);
  const [inbound, inquiries] = await Promise.all([
    prisma.whatsAppMessage.findMany({
      where: { conversationId: { in: ids }, direction: "in", createdAt: { gte: chatsFrom } },
      select: { conversationId: true, createdAt: true },
    }),
    prisma.whatsAppInquiry.findMany({
      where: { conversationId: { in: ids }, openedAt: { gte: chatsFrom } },
      select: { conversationId: true, openedAt: true },
    }),
  ]);
  const plan = planMissingWonInquiries({ rentals, conversations, inbound, inquiries, since });
  if (plan.length === 0) return 0;
  const { count } = await prisma.whatsAppInquiry.createMany({ data: plan });
  return count;
}

/** Marca como perdidas las consultas abiertas de estos chats: el chat pasa a Perdido y sale de "Hacer seguimiento" (el del bot). */
export async function loseInquiries(
  conversationIds: string[],
  reason: WhatsAppLostReason,
  note: string | null,
  byName: string,
): Promise<number> {
  const inChats = { in: conversationIds };
  const [{ count }] = await prisma.$transaction([
    prisma.whatsAppInquiry.updateMany({
      where: { conversationId: inChats, ...OPEN_INQUIRY },
      data: { lostAt: new Date(), lostReason: reason, lostNote: note, lostByName: byName },
    }),
    prisma.whatsAppConversation.updateMany({
      where: { id: inChats },
      data: { status: "lost", statusChangedAt: new Date() },
    }),
    prisma.whatsAppConversation.updateMany({
      where: { id: inChats, followUpByTeam: false },
      data: { followUpAt: null },
    }),
  ]);
  return count;
}

/** Vuelve a abrir una consulta cerrada. `false` si el chat ya tiene otra abierta. */
export async function reopenInquiry(id: string): Promise<boolean> {
  try {
    await prisma.whatsAppInquiry.update({
      where: { id },
      data: { wonAt: null, rentalId: null, lostAt: null, lostReason: null, lostNote: null, lostByName: null },
    });
    return true;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    throw err;
  }
}
