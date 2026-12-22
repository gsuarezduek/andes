"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { prisma } from "@/lib/prisma";
import { sendTextMessage, sendMediaMessage, reopenWithTemplate } from "@/lib/whatsapp/send";
import { sniffBinaryType } from "@/lib/whatsapp/attachment-kind";
import { JOB_STATUSES, LOST_REASONS, NO_TOPIC, SOURCES, parseCategory, parseStatus } from "@/lib/whatsapp/categories";
import { editInquiry, loseInquiries, reopenInquiry, saveInquiry } from "@/lib/whatsapp/inquiries";
import { cleanInquiry, type InquiryData } from "@/lib/whatsapp/classification-parse";
import { classifyConversation } from "@/lib/whatsapp/classify";
import { draftReply, type ReplyDraft } from "@/lib/whatsapp/bot/draft";
import { maybeRespondWithBot } from "@/lib/whatsapp/bot/respond";
import { hasBlank } from "@/lib/whatsapp/quick-reply-base";
import { hasUnresolvedMarker } from "@/lib/whatsapp/template-vars";
import { CHAT_SORT_COOKIE, parseChatSort } from "@/lib/whatsapp/list-sort";
import { getChatRentals } from "@/lib/whatsapp/chat-rentals";
import { searchInbox, type InboxSearchResult } from "@/lib/whatsapp/inbox-search";
import { INBOX_SEARCH_PAGE } from "@/lib/whatsapp/inbox-search-query";
import { renderBookingConfirmation } from "@/lib/booking-confirmation/server";
import { CONFIRMATION_RENTAL_SELECT } from "@/lib/booking-confirmation/data";
import { buildUsdRentalMessage } from "@/lib/booking-confirmation/usd-message";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";
import { CONFIRMATION_LINK_DAYS, getConfirmationDictionary, isConfirmationLocale } from "@/lib/booking-confirmation/dictionary";
import {
  setConversationRental,
  setConversationPinned,
  setChatStatus,
  setFollowUp,
  setTransferred,
  setUrgent,
  setSourceAuto,
  setSourceManual,
  bulkUpdateConversations,
  markConversationHandled,
  isSessionWindowOpen,
  setCategories,
  type BulkOp,
} from "@/lib/whatsapp/conversations";

export type MessageActionState = { error?: string };

const MAX_ATTACHMENT_BYTES = 16 * 1024 * 1024; // 16 MB — generoso para fotos/documentos, Meta valida el resto

/**
 * Ligado con `.bind(null, conversationId)` desde el form (contrato de
 * `useActionState`). Si el form trae un archivo (campo "file", ver
 * SendForm), manda la foto/video/documento con el texto como caption; si no,
 * manda el texto solo — un único form y una única action para los dos casos.
 */
export async function sendMessage(
  conversationId: string,
  _prev: MessageActionState,
  formData: FormData,
): Promise<MessageActionState> {
  const user = await requireUser();
  const text = String(formData.get("text") ?? "").trim();
  const file = formData.get("file");
  const replyToId = String(formData.get("replyToId") ?? "") || undefined;
  if (hasBlank(text)) return { error: "Falta completar lo que está entre corchetes." };
  if (hasUnresolvedMarker(text)) return { error: "Hay datos de la plantilla sin valor ({{…}}): reemplazalos a mano antes de enviar." };

  try {
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_ATTACHMENT_BYTES) return { error: "El archivo es demasiado grande (máximo 16 MB)." };
      const buffer = Buffer.from(await file.arrayBuffer());
      const mimeType = sniffBinaryType(buffer) ?? file.type ?? "application/octet-stream";
      await sendMediaMessage(
        conversationId,
        { buffer, mimeType, filename: file.name || "archivo" },
        text || undefined,
        user.id,
        displayName(user),
        undefined,
        replyToId,
      );
    } else {
      if (!text) return { error: "Escribí un mensaje." };
      await sendTextMessage(conversationId, text, user.id, displayName(user), replyToId);
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo enviar el mensaje." };
  }
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
  return {};
}

/**
 * Borrador con IA para el cuadro de texto. Nunca envía: lo revisa y lo manda el
 * operador con el botón de siempre.
 */
export async function suggestReply(conversationId: string): Promise<{ error?: string; draft?: ReplyDraft }> {
  await requireUser();
  try {
    return { draft: await draftReply(conversationId) };
  } catch (err) {
    console.error("whatsapp draft failed", err);
    return { error: "No se pudo armar el borrador. Probá de nuevo en un momento." };
  }
}

/** Una variable por línea, en el mismo orden que espera la plantilla. */
export async function reopenConversation(
  conversationId: string,
  _prev: MessageActionState,
  formData: FormData,
): Promise<MessageActionState> {
  const user = await requireUser();
  const templateId = String(formData.get("templateId") ?? "");
  if (!templateId) return { error: "Elegí una plantilla." };
  const variables = String(formData.get("variables") ?? "")
    .split("\n")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

  try {
    await reopenWithTemplate(conversationId, templateId, variables, user.id, displayName(user));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo mandar la plantilla." };
  }
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
  return {};
}

/**
 * "Bot a cargo" (v185). Prendido = delegado: el bot contesta siempre en este
 * chat (ver `botGate`) y, si lo último es un mensaje del cliente dentro de la
 * ventana de 24 h, lo responde en el momento. También limpia `transferredAt`:
 * pasárselo al bot es decir que ya no hace falta seguir marcado como
 * Transferido. Apagado = lo toma el equipo (el bot no contesta en este chat).
 */
export async function toggleConversationBot(conversationId: string, inCharge: boolean): Promise<{ error?: string }> {
  await requireUser();
  try {
    const conversation = await prisma.whatsAppConversation.update({
      where: { id: conversationId },
      data: inCharge
        ? { botEnabled: true, botDelegatedAt: new Date(), transferredAt: null }
        : { botEnabled: false, botDelegatedAt: null },
      select: { lastInboundAt: true, lastOutboundAt: true },
    });
    const clientWaiting =
      conversation.lastInboundAt != null &&
      (conversation.lastOutboundAt == null || conversation.lastOutboundAt < conversation.lastInboundAt);
    if (inCharge && clientWaiting && isSessionWindowOpen(conversation.lastInboundAt)) {
      after(() => maybeRespondWithBot(conversationId).catch((err) => console.error("whatsapp bot (delegated) failed", err)));
    }
  } catch (err) {
    console.error("whatsapp bot toggle failed", err);
    return { error: "No se pudo cambiar. Probá de nuevo." };
  }
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
  return {};
}

/** Fijar/quitar fijado — propio de Andes, compartido para todo el equipo (no por usuario). */
export async function toggleConversationPinned(conversationId: string, pinned: boolean) {
  await requireUser();
  await setConversationPinned(conversationId, pinned);
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
}

/** "Marcar como respondido": ver `markConversationHandled`. `seenUntil` = último entrante en pantalla. */
export async function markConversationAnswered(conversationId: string, seenUntil: string): Promise<{ error?: string }> {
  await requireUser();
  const seen = new Date(seenUntil);
  if (typeof conversationId !== "string" || Number.isNaN(seen.getTime())) return { error: "Conversación inválida." };
  try {
    const ok = await markConversationHandled(conversationId, seen);
    revalidatePath("/whatsapp", "layout");
    revalidatePath("/");
    return ok ? {} : { error: "El cliente escribió de nuevo. Revisá el último mensaje." };
  } catch (err) {
    console.error("whatsapp mark answered failed", err);
    return { error: "No se pudo marcar. Probá de nuevo." };
  }
}

const BULK_OPS: BulkOp[] = ["read", "unread", "archive", "unarchive"];

/**
 * Marcar leído / no leído y archivar, de a uno o en lote. `seenUntil`: ver
 * `bulkUpdateConversations`. Devuelve `{ error }` en vez de tirar.
 */
export async function bulkConversations(
  ids: string[],
  op: BulkOp,
  seenUntil: string,
): Promise<{ error?: string; count?: number }> {
  await requireUser();
  const cleanIds = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  const seen = new Date(seenUntil);
  if (cleanIds.length === 0 || !BULK_OPS.includes(op) || Number.isNaN(seen.getTime())) {
    return { error: "No hay conversaciones para actualizar." };
  }
  try {
    const count = await bulkUpdateConversations(cleanIds, op, seen);
    revalidatePath("/whatsapp", "layout");
    return { count };
  } catch (err) {
    console.error("whatsapp bulk update failed", err);
    return { error: "No se pudo actualizar. Probá de nuevo." };
  }
}

/** Estado de una postulación laboral ("new" = sin revisar). */
export async function setJobStatus(conversationId: string, status: string): Promise<{ error?: string }> {
  await requireUser();
  const parsed = JOB_STATUSES.find((s) => s.value === status)?.value;
  if (!parsed) return { error: "Estado inválido." };
  await prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { jobStatus: parsed === "new" ? null : parsed },
  });
  revalidatePath("/whatsapp", "layout");
  return {};
}

/** Etiqueta uno o varios chats a mano; `category: null` = volver a "Automática". */
export async function tagConversations(ids: string[], category: string | null): Promise<{ error?: string }> {
  await requireUser();
  const cleanIds = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  const parsed = category === NO_TOPIC ? NO_TOPIC : parseCategory(category);
  if (cleanIds.length === 0 || (category !== null && !parsed)) return { error: "Elegí una etiqueta." };
  try {
    await setCategories(cleanIds, parsed);
    if (parsed === "new_booking") {
      for (const id of cleanIds) await saveInquiry(id, null, { openIfMissing: true });
    }
    // De a uno se vuelve a analizar en el momento; en lote lo toma el cron.
    if (!parsed && cleanIds.length === 1) {
      after(() => classifyConversation(cleanIds[0]).catch((err) => console.error("whatsapp reclassify failed", err)));
    }
    revalidatePath("/whatsapp", "layout");
    return {};
  } catch (err) {
    console.error("whatsapp tag failed", err);
    return { error: "No se pudo etiquetar. Probá de nuevo." };
  }
}

/** Por dónde nos conoció el cliente; vacío = directo. Elegida a mano, la IA no la cambia. `"auto"` = de vuelta a automática. */
export async function setSource(conversationId: string, value: string): Promise<{ error?: string }> {
  await requireUser();
  if (value === "auto") {
    await setSourceAuto(conversationId);
    revalidatePath("/whatsapp", "layout");
    return {};
  }
  const source = SOURCES.find((s) => s.value === value)?.value ?? null;
  if (value && !source) return { error: "Fuente inválida." };
  await setSourceManual(conversationId, source);
  revalidatePath("/whatsapp", "layout");
  return {};
}

/** Estado del chat elegido a mano, de a uno o en lote; `null` = que lo muevan las reglas automáticas. */
export async function setConversationStatus(ids: string[], value: string | null): Promise<{ error?: string }> {
  await requireUser();
  const cleanIds = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  const status = parseStatus(value);
  if (cleanIds.length === 0 || (value !== null && !status)) return { error: "Elegí un estado." };
  try {
    await setChatStatus(cleanIds, status);
    revalidatePath("/whatsapp", "layout");
    return {};
  } catch (err) {
    console.error("whatsapp status failed", err);
    return { error: "No se pudo cambiar el estado. Probá de nuevo." };
  }
}

/** Prende/apaga una alerta a mano: Transferido, Hacer seguimiento o Urgente. */
export async function toggleConversationAlert(
  conversationId: string,
  alert: string,
  on: boolean,
): Promise<{ error?: string }> {
  await requireUser();
  if (alert === "transfer") await setTransferred(conversationId, on);
  else if (alert === "followUp") await setFollowUp(conversationId, on, true);
  else if (alert === "urgent") await setUrgent(conversationId, on);
  else return { error: "Alerta inválida." };
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
  return {};
}

/** Corrige a mano los datos de la consulta que sacó la IA. */
export async function updateInquiry(inquiryId: string, data: InquiryData): Promise<{ error?: string }> {
  await requireUser();
  if (data.startDate && data.endDate && data.endDate < data.startDate) {
    return { error: "La devolución no puede ser antes del retiro." };
  }
  try {
    await editInquiry(inquiryId, cleanInquiry(data));
    revalidatePath("/whatsapp", "layout");
    return {};
  } catch (err) {
    console.error("whatsapp inquiry update failed", err);
    return { error: "No se pudo guardar. Probá de nuevo." };
  }
}

/** Cierra como perdidas las consultas abiertas de uno o varios chats. */
export async function markInquiriesLost(ids: string[], reason: string, note: string): Promise<{ error?: string; count?: number }> {
  const user = await requireUser();
  const cleanIds = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  const parsed = LOST_REASONS.find((r) => r.value === reason)?.value;
  if (cleanIds.length === 0 || !parsed) return { error: "Elegí el motivo." };
  try {
    const count = await loseInquiries(cleanIds, parsed, String(note ?? "").trim().slice(0, 300) || null, displayName(user));
    revalidatePath("/whatsapp", "layout");
    return { count };
  } catch (err) {
    console.error("whatsapp inquiry lost failed", err);
    return { error: "No se pudo guardar. Probá de nuevo." };
  }
}

export async function reopenLostInquiry(inquiryId: string): Promise<{ error?: string }> {
  await requireUser();
  if (!(await reopenInquiry(inquiryId))) return { error: "Este chat ya tiene otra consulta abierta." };
  revalidatePath("/whatsapp", "layout");
  return {};
}

/** Vincula (o desvincula, `rentalId: null`) la conversación a una reserva. Ligado con `.bind()` desde botones y el buscador. */
export async function linkRental(conversationId: string, rentalId: string | null) {
  await requireUser();
  await setConversationRental(conversationId, rentalId);
  revalidatePath(`/whatsapp/${conversationId}`);
}

/**
 * v250: buscador de la bandeja (`ConversationList`). Busca en todos los chats
 * — abiertos, cerrados y postulaciones —, por nombre, teléfono y texto de los
 * mensajes, sin mayúsculas ni tildes. Ruta de un botón/tecla, no se pollea.
 * `limit` > una tanda solo para refrescar lo que ya se ve después de una acción.
 */
export async function searchConversations(
  query: string,
  offset = 0,
  limit = INBOX_SEARCH_PAGE,
): Promise<{ results: InboxSearchResult[]; hasMore: boolean }> {
  await requireUser();
  const config = await prisma.whatsAppBotConfig.findUnique({ where: { id: 1 } });
  return searchInbox(
    query,
    { offset: Math.max(0, Math.floor(offset)), limit: Math.min(200, Math.max(1, Math.floor(limit))) },
    config ?? undefined,
  );
}

export async function updateCustomer(customerId: string, conversationId: string, formData: FormData) {
  await requireUser();
  const name = String(formData.get("name") ?? "").trim() || null;
  const email = String(formData.get("email") ?? "").trim() || null;
  await prisma.customer.update({ where: { id: customerId }, data: { name, email } });
  revalidatePath(`/whatsapp/${conversationId}`);
}

/** Recuerda en este dispositivo cómo ordenar la lista de chats. */
export async function setChatSort(value: string): Promise<void> {
  await requireUser();
  const cookieStore = await cookies();
  cookieStore.set(CHAT_SORT_COOKIE, parseChatSort(value), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/whatsapp");
}

/**
 * Manda la confirmación de reserva (PDF, v176) al cliente del chat, como
 * documento con un texto en su idioma. Mismas reglas que un adjunto (ventana
 * de 24 h). Solo una reserva de este chat (vinculada o del mismo teléfono):
 * nunca el comprobante de otro cliente. No toca la reserva.
 */
export async function sendBookingConfirmation(
  conversationId: string,
  rentalId: string,
  lang: string,
): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!isConfirmationLocale(lang)) return { error: "Idioma inválido." };
  try {
    const conversation = await prisma.whatsAppConversation.findUnique({
      where: { id: conversationId },
      select: { rentalId: true, phoneE164: true },
    });
    if (!conversation) return { error: "No se encontró la conversación." };
    const rentals = await getChatRentals(conversation);
    const rental = rentals.find((r) => r.id === rentalId);
    if (!rental) return { error: "Esa reserva no es de este cliente." };
    if (rental.status === "cancelled") return { error: "La reserva está cancelada." };

    const result = await renderBookingConfirmation(rentalId, lang);
    if (!result) return { error: "No se encontró la reserva." };
    const dictionary = getConfirmationDictionary(lang);
    // v237: Meta baja el PDF de un link propio (no del de Chakra) y el texto
    // lleva el mismo link, por si el adjunto no le llega al cliente.
    await sendMediaMessage(
      conversationId,
      { buffer: result.pdf, mimeType: "application/pdf", filename: result.fileName },
      undefined,
      user.id,
      displayName(user),
      {
        until: new Date(Date.now() + CONFIRMATION_LINK_DAYS * 24 * 60 * 60 * 1000),
        caption: (url) =>
          `${dictionary.whatsappCaption(result.number)}\n\n${dictionary.whatsappLink(url, CONFIRMATION_LINK_DAYS)}`,
      },
    );
  } catch (err) {
    console.error("whatsapp booking confirmation failed", err);
    return { error: err instanceof Error ? err.message : "No se pudo enviar el comprobante." };
  }
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
  return {};
}

/** La reserva es de este chat (mismo criterio que el comprobante) y no está cancelada. */
async function chatRentalError(conversationId: string, rentalId: string): Promise<string | null> {
  const conversation = await prisma.whatsAppConversation.findUnique({
    where: { id: conversationId },
    select: { rentalId: true, phoneE164: true },
  });
  if (!conversation) return "No se encontró la conversación.";
  const rental = (await getChatRentals(conversation)).find((r) => r.id === rentalId);
  if (!rental) return "Esa reserva no es de este cliente.";
  if (rental.status === "cancelled") return "La reserva está cancelada.";
  return null;
}

/**
 * «Enviar en dólares» (v276): arma el texto con los datos de la reserva y su
 * precio pasado a dólares con el dólar de precios de hoy, para revisarlo antes
 * de mandarlo. No toca la reserva.
 */
export async function previewRentalUsdMessage(
  conversationId: string,
  rentalId: string,
  lang: string,
): Promise<{ text?: string; error?: string }> {
  await requireUser();
  if (!isConfirmationLocale(lang)) return { error: "Idioma inválido." };
  const invalid = await chatRentalError(conversationId, rentalId);
  if (invalid) return { error: invalid };
  const [rental, fx] = await Promise.all([
    prisma.rental.findUnique({ where: { id: rentalId }, select: CONFIRMATION_RENTAL_SELECT }),
    getPricingFx(),
  ]);
  if (!rental || rental.status === "out_of_service") return { error: "No se encontró la reserva." };
  const res = buildUsdRentalMessage(rental, lang, fx.rate);
  return "error" in res ? { error: res.error } : { text: res.text };
}

/** Manda el texto (revisado, y quizás corregido, por el empleado) de «Enviar en dólares». */
export async function sendRentalUsdMessage(
  conversationId: string,
  rentalId: string,
  text: string,
): Promise<{ error?: string }> {
  const user = await requireUser();
  const body = text.trim();
  if (!body) return { error: "El mensaje está vacío." };
  if (body.length > 4000) return { error: "El mensaje es demasiado largo." };
  const invalid = await chatRentalError(conversationId, rentalId);
  if (invalid) return { error: invalid };
  try {
    await sendTextMessage(conversationId, body, user.id, displayName(user));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo enviar el mensaje." };
  }
  revalidatePath(`/whatsapp/${conversationId}`);
  revalidatePath("/whatsapp");
  revalidatePath(`/rentals/${rentalId}`);
  return {};
}
