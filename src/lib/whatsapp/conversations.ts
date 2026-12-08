import "server-only";
import { prisma } from "@/lib/prisma";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { normalizePhone, phoneDigitForms } from "@/lib/whatsapp/phone";
import { SESSION_WINDOW_MS } from "@/lib/whatsapp/send";
import {
  INACTIVE_DAYS,
  awaitsClient,
  isMarkedUnread,
  owesReply,
  priorityRank,
  rentalToday,
  slaStatus,
  type SlaConfig,
  type TodayEvent,
} from "@/lib/whatsapp/triage";
import { OPEN_INQUIRY, closeWonInquiries } from "@/lib/whatsapp/inquiries";
import { sortConversations, type ChatSort } from "@/lib/whatsapp/list-sort";
import type { WhatsAppCategory } from "@prisma/client";

export function isSessionWindowOpen(lastInboundAt: Date | null): boolean {
  return Boolean(lastInboundAt && Date.now() - lastInboundAt.getTime() < SESSION_WINDOW_MS);
}

/**
 * "Pendiente de respuesta": llegó un mensaje del cliente que todavía no se
 * contestó (por Andes, el bot, o a mano desde la app — `lastOutboundAt`
 * cubre las tres) NI se vio en Andes (`lastReadAt`). Alcanza con que
 * cualquiera de las dos pase para que deje de estar pendiente — ver pedido
 * del dueño: un mensaje sin abrir en Andes pero ya respondido desde otro
 * lado no debe seguir marcado como pendiente.
 */
export function needsReply(c: { lastInboundAt: Date | null; lastOutboundAt: Date | null; lastReadAt: Date | null }): boolean {
  if (!c.lastInboundAt) return false;
  const answered = c.lastOutboundAt != null && c.lastOutboundAt.getTime() >= c.lastInboundAt.getTime();
  const viewed = c.lastReadAt != null && c.lastReadAt.getTime() >= c.lastInboundAt.getTime();
  return !answered && !viewed;
}

export type ConversationState = "confirm" | "transfer" | "unread" | "confirmed" | "followup" | "read";

/**
 * Estado de triage de la conversación, en orden de prioridad de arriba hacia
 * abajo: "confirm" (el bot detectó que el cliente aceptó una propuesta y
 * falta armar la reserva) > "transfer" (el bot escaló porque no estaba
 * seguro, ver WhatsAppBotEscalation) > "unread" (needsReply) > "confirmed"
 * (marcado a mano, ver `setConfirmed`) > "followup" (cotizamos, esperamos
 * que el cliente responda) > "read" (todo lo demás). Vincular una reserva o
 * marcar "confirmed" resuelven "confirm"/"followup"/"transfer" por igual
 * (`setConversationRental`/`setConfirmed` ya limpian esos campos al
 * hacerlo) — los chequeos `!c.rentalId` de acá son una segunda capa por si
 * queda algún dato viejo de antes de ese fix.
 */
export function conversationState(c: {
  rentalId: string | null;
  pendingConfirmationAt: Date | null;
  followUpAt: Date | null;
  confirmedAt: Date | null;
  transferredAt: Date | null;
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  lastReadAt: Date | null;
  markedUnreadAt?: Date | null;
}): ConversationState {
  if (c.pendingConfirmationAt && !c.rentalId) return "confirm";
  // Se resuelve solo apenas hay una salida (humano, o el bot si lo
  // reactivan) más nueva que el momento en que se escaló — el mensaje de
  // handoff en sí no cuenta porque se manda ANTES de setear transferredAt.
  const transferResolved =
    c.transferredAt != null && c.lastOutboundAt != null && c.lastOutboundAt.getTime() > c.transferredAt.getTime();
  if (c.transferredAt && !c.rentalId && !transferResolved) return "transfer";
  if (needsReply(c) || isMarkedUnread(c)) return "unread";
  if (c.confirmedAt) return "confirmed";
  const clientRepliedSince = c.lastInboundAt != null && c.lastInboundAt.getTime() > (c.followUpAt?.getTime() ?? -Infinity);
  if (c.followUpAt && !c.rentalId && !clientRepliedSince) return "followup";
  return "read";
}

/**
 * Marca el hilo como visto desde Andes — se llama al abrir la conversación (ver
 * [id]/page.tsx). Una postulación nueva pasa a "Visto".
 */
export async function markConversationRead(conversationId: string) {
  await prisma.whatsAppConversation.update({ where: { id: conversationId }, data: { lastReadAt: new Date() } });
  await prisma.whatsAppConversation.updateMany({
    where: { id: conversationId, category: "job", jobStatus: null },
    data: { jobStatus: "seen" },
  });
}

/** Adjuntos que mandó cada postulante (documentos y fotos), para bajarlos desde la bandeja. */
export async function listJobAttachments(conversationIds: string[]) {
  if (conversationIds.length === 0) return [];
  return prisma.whatsAppMessage.findMany({
    where: {
      conversationId: { in: conversationIds },
      direction: "in",
      media: { is: { kind: { in: ["document", "image"] }, deletedAt: null } },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      conversationId: true,
      media: { select: { storageKey: true, kind: true, mimeType: true, fileName: true } },
    },
  });
}

/**
 * Cantidad de conversaciones pendientes de respuesta — para el badge de
 * WhatsApp en el menú de navegación (mismo criterio que `taskCount`).
 * Se acota a conversaciones con algún entrante (`needsReply` siempre da
 * `false` sin eso) para no traer toda la tabla.
 */
export async function countNeedsReply(): Promise<number> {
  const rows = await prisma.whatsAppConversation.findMany({
    // Las postulaciones tienen su propia bandeja: no suman al contador del menú.
    where: { lastInboundAt: { not: null }, archivedAt: null, OR: [{ category: null }, { category: { not: "job" } }] },
    select: { lastInboundAt: true, lastOutboundAt: true, lastReadAt: true, markedUnreadAt: true },
  });
  return rows.filter((c) => needsReply(c) || isMarkedUnread(c)).length;
}

/**
 * Vincula (o desvincula, con `rentalId: null`) esta conversación a una
 * reserva puntual — elección explícita del equipo, a diferencia de
 * `findRelatedRentals` (coincidencia automática por teléfono, nunca
 * persistida). Útil para desambiguar cuando hay varias reservas candidatas o
 * el cliente escribe desde un número distinto al cargado en la reserva.
 *
 * Al vincular, limpia `pendingConfirmationAt`/`followUpAt`/`transferredAt`:
 * antes solo se "ignoraban" en `conversationState()` pero quedaban
 * prendidos en la base, así que el botón manual de "A recuperar"/"A
 * confirmar" (que lee el campo crudo, no el estado calculado) seguía
 * apareciendo activo aunque ya hubiera una reserva confirmada — bug real
 * reportado por el dueño.
 */
export async function setConversationRental(conversationId: string, rentalId: string | null) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: rentalId
      ? { rentalId, pendingConfirmationAt: null, followUpAt: null, transferredAt: null }
      : { rentalId },
  });
  if (rentalId) await closeWonInquiries(conversationId);
}

type InboundStats = { id: string; unread: number; awaitingSince: Date | null };

/**
 * Por conversación: entrantes sin leer (posteriores a la última lectura o
 * salida) y desde cuándo espera una respuesta (primer entrante posterior a la
 * última salida o al "leído" a mano; abrir el chat no corta la espera). Una
 * sola consulta para todo el listado.
 */
async function inboundStats(): Promise<Map<string, InboundStats>> {
  const rows = await prisma.$queryRaw<InboundStats[]>`
    SELECT c.id,
      COUNT(m.id) FILTER (
        WHERE m.created_at > COALESCE(GREATEST(c.last_read_at, c.last_outbound_at), 'epoch'::timestamp)
      )::int AS unread,
      MIN(m.created_at) FILTER (
        WHERE m.created_at > COALESCE(c.handled_at, 'epoch'::timestamp)
      ) AS "awaitingSince"
    FROM whatsapp_conversations c
    JOIN whatsapp_messages m ON m.conversation_id = c.id AND m.direction = 'in'
      AND m.created_at > COALESCE(c.last_outbound_at, 'epoch'::timestamp)
    GROUP BY c.id`;
  return new Map(rows.map((r) => [r.id, r]));
}

/** Reservas que se retiran o se devuelven hoy: para avisar en el listado si ese cliente escribe. */
async function todayEventFinder(now: Date) {
  const from = mendozaWallTimeToUtc(`${formatDateInput(now)}T00:00`);
  const day = { gte: from, lt: new Date(from.getTime() + 86_400_000) };
  const rentals = await prisma.rental.findMany({
    where: {
      OR: [
        { status: "reserved", bookingConfirmed: true, startAt: day },
        { status: "active", endAt: day },
      ],
    },
    select: { id: true, clientPhone: true, status: true, bookingConfirmed: true, startAt: true, endAt: true },
  });
  const events = rentals.flatMap((r) => {
    const event = rentalToday(r, now);
    return event ? [{ id: r.id, phone: r.clientPhone?.replace(/\D/g, "") || null, event }] : [];
  });
  return (c: { rentalId: string | null; phoneE164: string }): TodayEvent | null => {
    if (events.length === 0) return null;
    const forms = phoneDigitForms(c.phoneE164);
    return events.find((e) => e.id === c.rentalId || (e.phone && forms.includes(e.phone)))?.event ?? null;
  };
}

/** Postulaciones: bandeja aparte, no suman a la comercial. `OR null`: un `not` solo descartaría los sin etiqueta. */
const NOT_JOB = { OR: [{ category: null }, { category: { not: "job" as const } }] };

/**
 * Avisos para el Inicio: conversaciones que nos deben una respuesta (mismo
 * criterio que `owesReply`), y clientes que retiran o devuelven hoy,
 * escribieron y todavía no tienen respuesta.
 */
export async function getWhatsAppReminders() {
  const now = new Date();
  const lastInboundAt = prisma.whatsAppConversation.fields.lastInboundAt;
  const [dueInquiries, waiting, todayEventOf] = await Promise.all([
    prisma.whatsAppConversation.count({
      where: {
        archivedAt: null,
        lastInboundAt: { gt: new Date(now.getTime() - INACTIVE_DAYS * 86_400_000) },
        AND: [
          NOT_JOB,
          { OR: [{ lastOutboundAt: null }, { lastOutboundAt: { lt: lastInboundAt } }] },
          { OR: [{ handledAt: null }, { handledAt: { lt: lastInboundAt } }] },
        ],
      },
    }),
    prisma.whatsAppConversation.findMany({
      where: {
        archivedAt: null,
        lastInboundAt: { gte: mendozaWallTimeToUtc(`${formatDateInput(now)}T00:00`) },
        AND: [
          { OR: [{ lastOutboundAt: null }, { lastOutboundAt: { lt: lastInboundAt } }] },
          { OR: [{ handledAt: null }, { handledAt: { lt: lastInboundAt } }] },
        ],
      },
      orderBy: { lastInboundAt: "asc" },
      select: { id: true, phoneE164: true, rentalId: true, customer: { select: { name: true } } },
    }),
    todayEventFinder(now),
  ]);
  return {
    dueInquiries,
    today: waiting.flatMap((c) => {
      const event = todayEventOf(c);
      return event ? [{ id: c.id, name: c.customer?.name || c.phoneE164, event }] : [];
    }),
  };
}

/**
 * Conversaciones que el cierre automático cerraría ahora: abiertas y sin
 * mensajes de nadie en `INACTIVE_DAYS`. Quedan afuera las postulaciones
 * (bandeja aparte), las fijadas (alguien las quiere a mano) y los teléfonos
 * de entrenamiento del bot.
 */
async function inactiveConversationIds(now: Date): Promise<string[]> {
  const cutoff = new Date(now.getTime() - INACTIVE_DAYS * 86_400_000);
  const [rows, config] = await Promise.all([
    prisma.whatsAppConversation.findMany({
      where: {
        archivedAt: null,
        pinnedAt: null,
        AND: [NOT_JOB, { OR: [{ lastMessageAt: { lt: cutoff } }, { lastMessageAt: null, createdAt: { lt: cutoff } }] }],
      },
      select: { id: true, phoneE164: true },
    }),
    prisma.whatsAppBotConfig.findUnique({ where: { id: 1 }, select: { trainingPhones: true } }),
  ]);
  const training = new Set(((config?.trainingPhones as string[] | undefined) ?? []).map(normalizePhone));
  return rows.filter((c) => !training.has(normalizePhone(c.phoneE164))).map((c) => c.id);
}

/** Cuántas cerraría el cierre automático ahora (vista previa en la pestaña "Bandeja"). */
export async function countInactiveConversations(now = new Date()): Promise<number> {
  return (await inactiveConversationIds(now)).length;
}

/**
 * Cierra (archiva) las conversaciones inactivas con motivo "inactive". No
 * borra nada: si el cliente vuelve a escribir, se reabren solas (inbound.ts).
 */
export async function closeInactiveConversations(now = new Date()): Promise<number> {
  const ids = await inactiveConversationIds(now);
  if (ids.length === 0) return 0;
  const cutoff = new Date(now.getTime() - INACTIVE_DAYS * 86_400_000);
  // Repite la condición: un mensaje que llegó entre la lectura y el update no se cierra.
  const { count } = await prisma.whatsAppConversation.updateMany({
    where: {
      id: { in: ids },
      archivedAt: null,
      OR: [{ lastMessageAt: { lt: cutoff } }, { lastMessageAt: null }],
    },
    data: { archivedAt: now, archivedReason: "inactive" },
  });
  return count;
}

/** Lo corre el cron de `/api/sync`: solo cierra si se prendió en la pestaña "Bandeja". */
export async function autoCloseInactiveConversations(now = new Date()): Promise<number> {
  const config = await prisma.whatsAppBotConfig.findUnique({ where: { id: 1 }, select: { autoCloseInactive: true } });
  return config?.autoCloseInactive ? closeInactiveConversations(now) : 0;
}

/** Valores por defecto del schema, para llamadores sin la config a mano. */
const DEFAULT_CONFIG = { slaMinutes: 120, businessOpenHour: 9, businessCloseHour: 20 };

export async function listConversations(
  config: SlaConfig = DEFAULT_CONFIG,
  sort: ChatSort = "recent",
) {
  const now = new Date();
  const [conversations, stats, todayEventOf] = await Promise.all([
    prisma.whatsAppConversation.findMany({
      orderBy: { lastMessageAt: "desc" },
      include: {
        customer: true,
        assignedTo: { select: { id: true, name: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            body: true,
            viaTemplate: true,
            templateName: true,
            media: { select: { kind: true, mimeType: true, fileName: true } },
          },
        },
        inquiries: { where: OPEN_INQUIRY, take: 1 },
      },
    }),
    inboundStats(),
    todayEventFinder(now),
  ]);
  const rows = conversations.map(({ messages, inquiries, ...c }) => {
    const state = conversationState(c);
    const awaitingSince = stats.get(c.id)?.awaitingSince ?? null;
    const openInquiry = inquiries?.[0] ?? null;
    const todayEvent = todayEventOf(c);
    return {
      ...c,
      lastMessage: messages[0] ?? null,
      openInquiry,
      todayEvent,
      unreadCount: stats.get(c.id)?.unread ?? 0,
      needsReply: needsReply(c),
      state,
      sla: slaStatus({ ...c, awaitingSince }, config, now),
      owesReply: owesReply(c, now),
      awaitsClient: awaitsClient(c),
      rank: priorityRank({ ...c, awaitingSince, state, inquiryStart: openInquiry?.startDate ?? null, today: todayEvent }, now),
    };
  });
  return sortConversations(rows, sort);
}

/** Marca/descarta "A confirmar" a mano — el bot lo prende solo (ver reply.ts), esto es el escape manual. */
export async function setPendingConfirmation(conversationId: string, on: boolean) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { pendingConfirmationAt: on ? new Date() : null },
  });
}

/** Marca/descarta "A recuperar" a mano. */
export async function setFollowUp(conversationId: string, on: boolean) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { followUpAt: on ? new Date() : null },
  });
}

/**
 * Marca/descarta "Confirmado" a mano — nunca lo prende el bot. Al prenderlo,
 * limpia "A confirmar"/"A recuperar" (mismo criterio que vincular una
 * reserva, ver `setConversationRental`): si ya está confirmado, esos dos ya
 * no aplican. Al apagarlo, no toca nada más.
 */
export async function setConfirmed(conversationId: string, on: boolean) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: on ? { confirmedAt: new Date(), pendingConfirmationAt: null, followUpAt: null } : { confirmedAt: null },
  });
}

/**
 * Marca/descarta "Transferido" a mano. El bot lo prende solo al escalar
 * (ver whatsapp/bot/respond.ts `handoff()`); también se apaga solo al
 * volver a activar el bot para esta conversación (ver `toggleConversationBot`
 * en whatsapp/actions.ts) o al mandar cualquier mensaje después.
 */
export async function setTransferred(conversationId: string, on: boolean) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { transferredAt: on ? new Date() : null },
  });
}

export type BulkOp = "read" | "unread" | "archive" | "unarchive";

/**
 * Acciones en lote del listado. `seenUntil` es el último entrante que el
 * empleado tenía en pantalla: un mensaje que llegó después no se marca como
 * leído sin que nadie lo haya visto.
 */
export async function bulkUpdateConversations(ids: string[], op: BulkOp, seenUntil: Date): Promise<number> {
  const now = new Date();
  const where = { id: { in: ids } };
  if (op === "read") {
    const { count } = await prisma.whatsAppConversation.updateMany({
      where: { ...where, OR: [{ lastInboundAt: null }, { lastInboundAt: { lte: seenUntil } }] },
      data: { lastReadAt: seenUntil, handledAt: seenUntil, markedUnreadAt: null, alertAt: null, alertTerm: null },
    });
    return count;
  }
  const data =
    op === "unread"
      ? { markedUnreadAt: now, handledAt: null }
      : op === "archive"
        ? { archivedAt: now, archivedReason: "manual" as const, pinnedAt: null }
        : { archivedAt: null, archivedReason: null };
  const { count } = await prisma.whatsAppConversation.updateMany({ where, data });
  return count;
}

/**
 * Etiqueta puesta por una persona: la IA no la pisa. Con `null` vuelve a
 * "Automática" y se analiza de nuevo (`classifiedAt: null`, lo toma el cron).
 */
export async function setCategories(ids: string[], category: WhatsAppCategory | null): Promise<void> {
  await prisma.whatsAppConversation.updateMany({
    where: { id: { in: ids } },
    data: category ? { category, categoryManual: true } : { categoryManual: false, classifiedAt: null },
  });
  // No era una consulta de alquiler: que no quede como consulta abierta ni en las métricas.
  if (category === "job" || category === "vendor") {
    await prisma.whatsAppInquiry.deleteMany({ where: { conversationId: { in: ids }, ...OPEN_INQUIRY } });
  }
}

/** Fija (o quita el fijado, `pinned: false`) una conversación — propio de Andes, compartido para todo el equipo. */
export async function setConversationPinned(conversationId: string, pinned: boolean) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { pinnedAt: pinned ? new Date() : null },
  });
}

/** Mismo select que `findRelatedRentals` — así ambos bloques (vinculada / candidatas automáticas) renderizan igual. */
const RENTAL_CARD_SELECT = {
  id: true,
  clientName: true,
  status: true,
  bookingConfirmed: true,
  startAt: true,
  endAt: true,
} as const;

export async function getConversation(id: string) {
  return prisma.whatsAppConversation.findUnique({
    where: { id },
    include: {
      customer: true,
      assignedTo: { select: { id: true, name: true } },
      rental: { select: RENTAL_CARD_SELECT },
      // La abierta si hay; si no, la última cerrada.
      inquiries: { orderBy: { openedAt: "desc" }, take: 5 },
      messages: {
        orderBy: { createdAt: "asc" },
        include: { media: true },
      },
    },
  });
}

/**
 * Conversación vinculada a esta reserva (link manual, ver `setConversationRental`)
 * — para la pestaña "WhatsApp" del detalle de la reserva. `findFirst` porque
 * el schema no fuerza 1:1 (`rentalId` no es único); en la práctica solo hay
 * una, y si hubiera más de una se muestra la más activa.
 */
export async function getConversationForRental(rentalId: string) {
  return prisma.whatsAppConversation.findFirst({
    where: { rentalId },
    orderBy: { lastMessageAt: "desc" },
    select: {
      id: true,
      phoneE164: true,
      lastInboundAt: true,
      messages: {
        orderBy: { createdAt: "asc" },
        include: { media: true },
      },
    },
  });
}

/**
 * Ids de las reservas con el mismo teléfono que este chat, escrito como sea
 * (ver `phoneDigitForms`). No hay FK entre `Rental` y `Customer`.
 */
export async function rentalIdsByPhone(phoneE164: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM rentals
    WHERE regexp_replace(client_phone, '[^0-9]', '', 'g') = ANY(${phoneDigitForms(phoneE164)})`;
  return rows.map((r) => r.id);
}

/** Reservas candidatas a ser las de este chat, por teléfono. */
export async function findRelatedRentals(phoneE164: string) {
  const ids = await rentalIdsByPhone(phoneE164);
  if (ids.length === 0) return [];
  return prisma.rental.findMany({
    where: { id: { in: ids } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: RENTAL_CARD_SELECT,
  });
}

/**
 * Vincula sola la conversación cuando `findRelatedRentals` encuentra
 * exactamente UNA candidata vigente (reservada o en curso) o, si no hay
 * vigentes, una sola en total — con 0 o 2+ sigue haciendo falta elegir a mano
 * (`linkRental`/`RentalLinkPicker`), para no arriesgar vincular la reserva
 * equivocada cuando hay ambigüedad. Nunca pisa un vínculo ya
 * elegido/quitado a mano: si `rentalId` no es null (haya quedado en algo o
 * se haya quitado explícitamente), no hace nada. Se llama fire-and-forget
 * (`after()`) al llegar un mensaje nuevo y al abrir la conversación — mismo
 * patrón que `markConversationRead`.
 */
export async function autoLinkRentalIfUnambiguous(conversationId: string, phoneE164: string): Promise<void> {
  const conversation = await prisma.whatsAppConversation.findUnique({
    where: { id: conversationId },
    select: { rentalId: true },
  });
  if (!conversation || conversation.rentalId) return;

  const candidates = await findRelatedRentals(phoneE164);
  const current = candidates.filter((r) => r.status === "reserved" || r.status === "active");
  const options = current.length > 0 ? current : candidates;
  if (options.length !== 1) return;

  await setConversationRental(conversationId, options[0].id);
}
