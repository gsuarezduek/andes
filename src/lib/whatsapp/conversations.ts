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
import {
  autoStatusFromFacts,
  followUpActive,
  mentionsPrice,
  nextAutoStatus,
  rentalCountsAsConfirmed,
  transferActive,
  triageRank,
  urgency,
  type ChatAlerts,
} from "@/lib/whatsapp/labels";
import { dateToKey } from "@/lib/rooms/dates";
import { isInternalChat } from "@/lib/whatsapp/categories";
import { Prisma, type WhatsAppCategory, type WhatsAppChatStatus, type WhatsAppSource } from "@prisma/client";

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

/** Alertas del chat (v175), ver `labels.ts`. Un chat interno (v231) no tiene ninguna. */
export function chatAlerts(
  c: Parameters<typeof transferActive>[0] &
    Parameters<typeof followUpActive>[0] &
    Parameters<typeof urgency>[0] &
    Parameters<typeof isInternalChat>[0],
  ctx: Parameters<typeof urgency>[1],
): ChatAlerts {
  if (isInternalChat(c)) return { transfer: false, followUp: false, urgent: null };
  return { transfer: transferActive(c), followUp: followUpActive(c), urgent: urgency(c, ctx) };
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
 * Al vincular, apaga "Transferido" y el seguimiento del bot (el de un
 * comprobante para el equipo sigue), y si la reserva está confirmada o pagada
 * el chat pasa a Confirmado (regla de v175).
 */
export async function setConversationRental(conversationId: string, rentalId: string | null) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: rentalId ? { rentalId, transferredAt: null } : { rentalId },
  });
  if (!rentalId) return;
  await prisma.whatsAppConversation.updateMany({
    where: { id: conversationId, followUpByTeam: false },
    data: { followUpAt: null },
  });
  await closeWonInquiries(conversationId);
  await syncStatusFromRental(conversationId);
}

/**
 * Regla automática del estado (v175): lleva el chat a `target` si la regla
 * está prendida y `nextAutoStatus` lo permite (solo hacia adelante, sin pisar
 * lo elegido a mano). Devuelve el estado nuevo o null si no cambió.
 */
export async function applyAutoStatus(
  conversationId: string,
  target: WhatsAppChatStatus,
  opts: { fromRental?: boolean } = {},
): Promise<WhatsAppChatStatus | null> {
  const [conversation, rules] = await Promise.all([
    prisma.whatsAppConversation.findUnique({
      where: { id: conversationId },
      select: { status: true, statusManual: true, category: true, categoryManual: true },
    }),
    labelRules(),
  ]);
  // Un chat interno (v231) no tiene estado comercial: ninguna regla lo mueve.
  if (!conversation || isInternalChat(conversation)) return null;
  const ruleOn =
    target === "quoted" ? rules.ruleQuoted : target === "to_confirm" ? rules.ruleToConfirm : target === "confirmed" ? rules.ruleConfirmed : false;
  if (!ruleOn) return null;
  const next = nextAutoStatus(conversation.status, conversation.statusManual, target, opts);
  if (!next) return null;
  // Repite el estado leído: si otro proceso lo cambió en el medio, no lo pisa.
  const { count } = await prisma.whatsAppConversation.updateMany({
    where: { id: conversationId, status: conversation.status },
    data: { status: next, statusChangedAt: new Date(), ...(next === "confirmed" ? { statusManual: false } : {}) },
  });
  return count > 0 ? next : null;
}

/** Reglas automáticas de etiquetas, con los valores por defecto si no existe la fila. */
export async function labelRules() {
  const config = await prisma.whatsAppBotConfig.findUnique({
    where: { id: 1 },
    select: { ruleQuoted: true, ruleToConfirm: true, ruleConfirmed: true, urgentHours: true, depositPercent: true },
  });
  return config ?? { ruleQuoted: true, ruleToConfirm: true, ruleConfirmed: true, urgentHours: 12, depositPercent: null };
}

/** "Confirmado" cuando la reserva vinculada está confirmada o pagada en Andes. */
export async function syncStatusFromRental(conversationId: string): Promise<void> {
  const conversation = await prisma.whatsAppConversation.findUnique({
    where: { id: conversationId },
    select: { rental: { select: { status: true, bookingConfirmed: true } } },
  });
  if (conversation?.rental && rentalCountsAsConfirmed(conversation.rental)) {
    await applyAutoStatus(conversationId, "confirmed", { fromRental: true });
  }
}

/**
 * Lo corre el cron de `/api/sync` después de importar las reservas: los chats
 * con una reserva vinculada que ya quedó confirmada o pagada pasan a
 * Confirmado. Devuelve cuántos cambiaron.
 */
export async function syncConfirmedStatuses(): Promise<number> {
  if (!(await labelRules()).ruleConfirmed) return 0;
  const rows = await prisma.whatsAppConversation.findMany({
    where: {
      status: { not: "confirmed" },
      rental: {
        is: {
          OR: [{ status: { in: ["active", "finished"] } }, { status: "reserved", bookingConfirmed: true }],
        },
      },
    },
    select: { id: true },
  });
  let changed = 0;
  for (const row of rows) {
    if (await applyAutoStatus(row.id, "confirmed", { fromRental: true })) changed++;
  }
  return changed;
}

type InboundStats = { id: string; unread: number; awaitingSince: Date | null };

/**
 * Por conversación: entrantes sin leer (posteriores a la última lectura o
 * salida) y desde cuándo espera una respuesta (primer entrante posterior a la
 * última salida o al "leído" a mano; abrir el chat no corta la espera). Una
 * sola consulta para todo el listado.
 */
async function inboundStats(ids?: string[]): Promise<Map<string, InboundStats>> {
  const onlyIds = ids ? Prisma.sql`AND c.id IN (${ids.length ? Prisma.join(ids) : Prisma.sql`NULL`})` : Prisma.empty;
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
    WHERE TRUE ${onlyIds}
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

/**
 * Retiros dentro de las próximas `hours` horas (reservas confirmadas o no),
 * para la alerta Urgente. Mismo cruce por teléfono que `todayEventFinder`.
 */
async function upcomingPickupFinder(now: Date, hours: number) {
  if (hours <= 0) return () => null;
  const rentals = await prisma.rental.findMany({
    where: { status: "reserved", startAt: { gte: now, lte: new Date(now.getTime() + hours * 3_600_000) } },
    select: { id: true, clientPhone: true, startAt: true },
  });
  const rows = rentals.map((r) => ({ id: r.id, phone: r.clientPhone?.replace(/\D/g, "") || null, at: r.startAt }));
  return (c: { rentalId: string | null; phoneE164: string }): Date | null => {
    if (rows.length === 0) return null;
    const forms = phoneDigitForms(c.phoneE164);
    return rows.find((r) => r.id === c.rentalId || (r.phone && forms.includes(r.phone)))?.at ?? null;
  };
}

/** Retiro pedido en una consulta: el día y la hora que dijo el cliente (sin hora, el mediodía). */
export function inquiryPickupAt(i: { startDate: Date | null; pickupTime: string | null } | null): Date | null {
  if (!i?.startDate) return null;
  return mendozaWallTimeToUtc(`${dateToKey(i.startDate)}T${i.pickupTime ?? "12:00"}`);
}

/** Postulaciones: bandeja aparte, no suman a la comercial. `OR null`: un `not` solo descartaría los sin etiqueta. */
const NOT_JOB = { OR: [{ category: null }, { category: { not: "job" as const } }] };

/** Campos que necesita `owesReply` (incluida la reserva vinculada, v181). */
const OWES_REPLY_SELECT = {
  category: true,
  categoryManual: true,
  lastInboundAt: true,
  lastOutboundAt: true,
  handledAt: true,
  archivedAt: true,
  rental: { select: { status: true, endAt: true } },
} as const;

/**
 * Avisos para el Inicio: conversaciones que nos deben una respuesta
 * (`owesReply`, el mismo filtro que la pestaña "Por responder"), y clientes que retiran o devuelven hoy,
 * escribieron y todavía no tienen respuesta.
 */
export async function getWhatsAppReminders() {
  const now = new Date();
  const lastInboundAt = prisma.whatsAppConversation.fields.lastInboundAt;
  const [candidates, waiting, todayEventOf] = await Promise.all([
    // La regla de la reserva terminada compara contra otra tabla: se filtra con `owesReply`.
    prisma.whatsAppConversation.findMany({
      where: {
        archivedAt: null,
        lastInboundAt: { gt: new Date(now.getTime() - INACTIVE_DAYS * 86_400_000) },
        AND: [
          NOT_JOB,
          { OR: [{ lastOutboundAt: null }, { lastOutboundAt: { lt: lastInboundAt } }] },
          { OR: [{ handledAt: null }, { handledAt: { lt: lastInboundAt } }] },
        ],
      },
      select: OWES_REPLY_SELECT,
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
    dueInquiries: candidates.filter((c) => owesReply(c, now)).length,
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
const DEFAULT_CONFIG = { slaMinutes: 120, businessOpenHour: 9, businessCloseHour: 20, urgentHours: 12 };

/**
 * Todos los chats de la bandeja, ordenados y con lo que hace falta para
 * filtrarlos y contarlos, sin el nombre ni el último mensaje: eso lo agrega
 * `withListDetails` solo a los que se muestran (v298).
 */
export async function listInbox(
  config: SlaConfig & { urgentHours: number } = DEFAULT_CONFIG,
  sort: ChatSort = "recent",
  /** v250: solo estos chats (resultados del buscador de la bandeja). */
  filter: { ids?: string[] } = {},
) {
  const now = new Date();
  const [conversations, stats, todayEventOf, pickupOf] = await Promise.all([
    prisma.whatsAppConversation.findMany({
      where: filter.ids ? { id: { in: filter.ids } } : undefined,
      orderBy: { lastMessageAt: "desc" },
      include: {
        inquiries: { where: OPEN_INQUIRY, take: 1 },
        rental: { select: { status: true, endAt: true } },
      },
    }),
    inboundStats(filter.ids),
    todayEventFinder(now),
    upcomingPickupFinder(now, config.urgentHours),
  ]);
  const rows = conversations.map(({ inquiries, ...c }) => {
    const awaitingSince = stats.get(c.id)?.awaitingSince ?? null;
    const openInquiry = inquiries?.[0] ?? null;
    const todayEvent = todayEventOf(c);
    const unread = needsReply(c) || isMarkedUnread(c);
    const owes = owesReply(c, now);
    const alerts = chatAlerts(c, {
      now,
      pickupAt: pickupOf(c) ?? inquiryPickupAt(openInquiry),
      urgentHours: config.urgentHours,
      owesReply: owes,
    });
    return {
      ...c,
      openInquiry,
      todayEvent,
      unreadCount: stats.get(c.id)?.unread ?? 0,
      needsReply: needsReply(c),
      unread,
      alerts,
      sla: slaStatus({ ...c, awaitingSince }, config, now),
      owesReply: owes,
      awaitsClient: awaitsClient(c),
      rank: priorityRank({ ...c, awaitingSince, unread, alerts, inquiryStart: openInquiry?.startDate ?? null, today: todayEvent }, now),
      triage: triageRank({ alerts, unread, status: c.status }),
    };
  });
  return sortConversations(rows, sort);
}

export type InboxRow = Awaited<ReturnType<typeof listInbox>>[number];

/** Último mensaje de cada chat. Con SQL: un `take: 1` anidado de Prisma lee todos los mensajes y descarta el resto. */
async function lastMessages(ids: string[]) {
  const found = await prisma.$queryRaw<{ id: string }[]>`
    SELECT m.id
    FROM unnest(${ids}::text[]) AS c(id)
    CROSS JOIN LATERAL (
      SELECT id FROM whatsapp_messages
      WHERE conversation_id = c.id
      ORDER BY created_at DESC
      LIMIT 1
    ) m`;
  if (found.length === 0) return new Map<string, never>();
  const messages = await prisma.whatsAppMessage.findMany({
    where: { id: { in: found.map((m) => m.id) } },
    select: {
      conversationId: true,
      body: true,
      viaTemplate: true,
      templateName: true,
      media: { select: { kind: true, mimeType: true, fileName: true } },
    },
  });
  return new Map(messages.map(({ conversationId, ...m }) => [conversationId, m]));
}

/** Suma a las filas lo que solo hace falta para mostrarlas: cliente, asignado y último mensaje. */
export async function withListDetails(rows: InboxRow[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [people, last] = await Promise.all([
    prisma.whatsAppConversation.findMany({
      where: { id: { in: ids } },
      select: { id: true, customer: { select: { name: true } }, assignedTo: { select: { id: true, name: true } } },
    }),
    lastMessages(ids),
  ]);
  const byId = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => ({
    ...r,
    customer: byId.get(r.id)?.customer ?? null,
    assignedTo: byId.get(r.id)?.assignedTo ?? null,
    lastMessage: last.get(r.id) ?? null,
  }));
}

/** Los chats elegidos, listos para mostrar (resultados del buscador). */
export async function listConversations(...args: Parameters<typeof listInbox>) {
  return withListDetails(await listInbox(...args));
}

/** Estado elegido por una persona (las reglas automáticas no lo mueven). `null` = vuelve a automático. */
export async function setChatStatus(ids: string[], status: WhatsAppChatStatus | null) {
  if (status) {
    await prisma.whatsAppConversation.updateMany({
      where: { id: { in: ids } },
      data: { status, statusManual: true, statusChangedAt: new Date() },
    });
  } else {
    // Volver a automático: el estado que le toca por lo que pasó (v179).
    const rules = await labelRules();
    for (const id of ids) {
      const auto = await autoStatusOf(id, rules);
      if (!auto) continue;
      await prisma.whatsAppConversation.updateMany({
        where: { id },
        data: { statusManual: false, ...(auto.changed ? { status: auto.status, statusChangedAt: new Date() } : {}) },
      });
    }
  }
  // Perdido (a mano o recalculado): ya no hace falta el seguimiento del bot.
  await prisma.whatsAppConversation.updateMany({
    where: { id: { in: ids }, status: "lost", followUpByTeam: false, followUpAt: { not: null } },
    data: { followUpAt: null },
  });
}

/** Recalcula el estado de un chat desde los hechos: reserva, consulta perdida, link o comprobante, precio enviado. */
async function autoStatusOf(
  conversationId: string,
  rules: Awaited<ReturnType<typeof labelRules>>,
): Promise<{ status: WhatsAppChatStatus; changed: boolean } | null> {
  const [conversation, link, receipt, outbound] = await Promise.all([
    prisma.whatsAppConversation.findUnique({
      where: { id: conversationId },
      select: {
        status: true,
        rental: { select: { status: true, bookingConfirmed: true } },
        inquiries: { orderBy: { openedAt: "desc" }, take: 1, select: { lostAt: true } },
      },
    }),
    prisma.rentalQuote.findFirst({
      where: { conversationId, isTest: false, bookingToken: { not: null } },
      select: { id: true },
    }),
    prisma.whatsAppMessage.findFirst({
      where: { conversationId, direction: "in", media: { is: { analysis: { path: ["kind"], equals: "payment_receipt" } } } },
      select: { id: true },
    }),
    prisma.whatsAppMessage.findMany({ where: { conversationId, direction: "out", body: { not: null } }, select: { body: true } }),
  ]);
  if (!conversation) return null;
  const status = autoStatusFromFacts(
    {
      rentalConfirmed: Boolean(conversation.rental && rentalCountsAsConfirmed(conversation.rental)),
      inquiryLost: Boolean(conversation.inquiries[0]?.lostAt),
      toConfirm: Boolean(link || receipt),
      priceSent: outbound.some((m) => mentionsPrice(m.body)),
    },
    rules,
  );
  return { status, changed: status !== conversation.status };
}

/**
 * Prende/apaga "Hacer seguimiento". `byTeam`: lo pide el equipo (a mano o un
 * comprobante) y no se resuelve solo cuando el cliente escribe; sin eso es el
 * del bot (quedó esperando al cliente).
 */
export async function setFollowUp(conversationId: string, on: boolean, byTeam = true) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: on ? { followUpAt: new Date(), followUpByTeam: byTeam } : { followUpAt: null, followUpByTeam: false },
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

/** Urgente a mano. Apagarlo silencia también la urgencia calculada por un rato (ver `urgency`). */
export async function setUrgent(conversationId: string, on: boolean) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: on ? { urgentAt: new Date(), urgentDismissedAt: null } : { urgentAt: null, urgentDismissedAt: new Date() },
  });
}

/** Fuente elegida por una persona (también "Directo", con `null`): la IA no la cambia. */
export async function setSourceManual(conversationId: string, source: WhatsAppSource | null) {
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { source, sourceManual: true },
  });
}

/**
 * Fuente de vuelta a automática (v179): "Cliente repetido" si ya alquiló antes
 * de empezar el chat, si no Directo. Lo que diga el cliente lo vuelve a tomar
 * la IA con el próximo análisis del chat.
 */
export async function setSourceAuto(conversationId: string): Promise<void> {
  const conversation = await prisma.whatsAppConversation.findUnique({
    where: { id: conversationId },
    select: { phoneE164: true, createdAt: true },
  });
  if (!conversation) return;
  const repeat = await rentedBefore(conversation.phoneE164, conversation.createdAt);
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { source: repeat ? "repeat_customer" : null, sourceManual: false },
  });
}

/** ¿Este teléfono ya alquiló antes de empezar el chat? (reserva en curso o terminada). */
export async function rentedBefore(phoneE164: string, before: Date): Promise<boolean> {
  const ids = await rentalIdsByPhone(phoneE164);
  if (ids.length === 0) return false;
  const rental = await prisma.rental.findFirst({
    where: { id: { in: ids }, status: { in: ["active", "finished"] }, startAt: { lt: before } },
    select: { id: true },
  });
  return rental != null;
}

/**
 * "Marcar como respondido" (cabecera del chat, v181): sale de "Por responder"
 * sin mandar nada hasta que el cliente vuelva a escribir. Solo escribe
 * `handledAt`: no toca mensajes, leído, etiquetas ni alertas. Si llegó un
 * mensaje después del que se veía en pantalla (`seenUntil`), no marca nada.
 */
export async function markConversationHandled(id: string, seenUntil: Date): Promise<boolean> {
  const { count } = await prisma.whatsAppConversation.updateMany({
    where: { id, lastInboundAt: { not: null, lte: seenUntil } },
    data: { handledAt: seenUntil },
  });
  return count > 0;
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
 * Etiqueta puesta por una persona: la IA no la pisa. `"none"` = sin tema, a
 * mano (v179). Con `null` vuelve a "Automática" y se analiza de nuevo
 * (`classifiedAt: null`, lo toma el cron). Equipo o Proveedor a mano = chat
 * interno (v231): se apagan las alertas que tenía, así no vuelven si después
 * se le cambia el tema.
 */
export async function setCategories(ids: string[], category: WhatsAppCategory | "none" | null): Promise<void> {
  await prisma.whatsAppConversation.updateMany({
    where: { id: { in: ids } },
    data:
      category === "none"
        ? { category: null, categoryManual: true }
        : category
          ? { category, categoryManual: true }
          : { categoryManual: false, classifiedAt: null },
  });
  if (category && category !== "none" && isInternalChat({ category, categoryManual: true })) {
    await prisma.whatsAppConversation.updateMany({
      where: { id: { in: ids } },
      data: { followUpAt: null, followUpByTeam: false, urgentAt: null, alertAt: null, alertTerm: null, transferredAt: null },
    });
  }
  // No era una consulta de alquiler: que no quede como consulta abierta ni en las métricas.
  if (category === "job" || category === "vendor" || category === "team") {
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
      notes: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, text: true, createdByName: true, createdAt: true } },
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
