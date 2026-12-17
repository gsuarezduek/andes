import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { storage } from "@/lib/storage";
import { env } from "@/lib/env";
import { getDecryptedAccount } from "@/lib/whatsapp/settings";
import { sendSessionTextMessage, sendTemplateMessage, uploadMedia, sendMediaByLink } from "@/lib/whatsapp/chakra";
import { classifyOutboundAttachment } from "@/lib/whatsapp/attachment-kind";
import { mentionsPrice } from "@/lib/whatsapp/labels";

/**
 * Regla automática "Cotizado" (v175): le mandamos un precio. Import dinámico
 * porque conversations.ts importa este módulo.
 */
export async function markQuotedIfPrice(conversationId: string, text: string | null | undefined): Promise<void> {
  if (!mentionsPrice(text)) return;
  const { applyAutoStatus } = await import("@/lib/whatsapp/conversations");
  await applyAutoStatus(conversationId, "quoted").catch((err) => console.error("whatsapp quoted rule failed", err));
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "application/pdf": "pdf",
};
function extensionForMime(mime: string): string {
  return EXTENSION_BY_MIME[mime] ?? (mime.split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "");
}

export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Contestó una persona: se apaga la alerta por palabra sensible. El bot no la apaga. */
const ALERT_ATTENDED = { alertAt: null, alertTerm: null };

async function requireAccount() {
  const account = await getDecryptedAccount();
  if (!account) throw new Error("No hay ninguna cuenta de WhatsApp conectada. Configurala primero en Configuración → WhatsApp.");
  return account;
}

/** Conversación + chequeo de ventana de 24hs, compartido por texto y adjuntos. */
async function requireOpenWindow(conversationId: string) {
  const conversation = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: conversationId } });
  const withinWindow =
    conversation.lastInboundAt && Date.now() - conversation.lastInboundAt.getTime() < SESSION_WINDOW_MS;
  if (!withinWindow) {
    throw new Error(
      "Pasaron más de 24hs desde el último mensaje del cliente — hay que retomar la conversación con una plantilla.",
    );
  }
  return conversation;
}

/**
 * v240: el `waMessageId` del mensaje que se cita ("Responder"), a partir del
 * id de Andes. Tiene que ser de esta misma conversación y tener id de Meta.
 */
async function resolveReplyTo(conversationId: string, replyToMessageId: string | undefined): Promise<string | undefined> {
  if (!replyToMessageId) return undefined;
  const quoted = await prisma.whatsAppMessage.findFirst({
    where: { id: replyToMessageId, conversationId },
    select: { waMessageId: true },
  });
  if (!quoted?.waMessageId) throw new Error("No se encontró el mensaje que querés responder. Sacá la cita y probá de nuevo.");
  return quoted.waMessageId;
}

async function sendOutboundText(
  conversationId: string,
  text: string,
  sender: { sentById?: string; sentByName?: string; sentByBot?: boolean },
  replyToMessageId?: string,
) {
  const conversation = await requireOpenWindow(conversationId);
  const account = await requireAccount();
  const replyToWaId = await resolveReplyTo(conversationId, replyToMessageId);
  const { waMessageId } = await sendSessionTextMessage(account, conversation.phoneE164, text, replyToWaId);

  const now = new Date();
  await prisma.$transaction([
    prisma.whatsAppMessage.create({
      data: {
        conversationId,
        waMessageId,
        direction: "out",
        body: text,
        sentById: sender.sentById,
        sentByName: sender.sentByName,
        sentByBot: sender.sentByBot ?? false,
        replyToWaId,
      },
    }),
    prisma.whatsAppConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: now, lastOutboundAt: now, ...(sender.sentByBot ? {} : ALERT_ATTENDED) },
    }),
  ]);
  await markQuotedIfPrice(conversationId, text);
}

/**
 * Mensaje de texto libre de un miembro del equipo. Solo dentro de la ventana
 * de 24hs. `replyToMessageId` (id de Andes): lo manda como respuesta citada.
 */
export async function sendTextMessage(
  conversationId: string,
  text: string,
  userId: string,
  userName: string,
  replyToMessageId?: string,
) {
  await sendOutboundText(conversationId, text, { sentById: userId, sentByName: userName }, replyToMessageId);
}

/** Respuesta automática del bot de IA. Mismas reglas de ventana que un mensaje humano. */
export async function sendBotTextMessage(conversationId: string, text: string) {
  await sendOutboundText(conversationId, text, { sentByBot: true });
}

/** URL pública de un adjunto con `publicUntil` (ruta `/d`, sin sesión). El nombre es solo lo que ve el cliente. */
export function publicMediaUrl(mediaId: string, filename: string): string {
  return `${env.appUrl.replace(/\/$/, "")}/d/${mediaId}/${encodeURIComponent(filename)}`;
}

/**
 * Foto/video/documento que manda un miembro del equipo, con caption opcional
 * (mismas reglas de ventana de 24hs que un mensaje de texto).
 *
 * Sin `publicLink` (el 📎): primero sube a Chakra y manda por el link que da
 * Chakra (ver chakra.ts); solo si eso funciona guarda una copia propia (R2,
 * bajo `whatsapp/`) + el registro en `WhatsAppMedia`/`WhatsAppMessage`, así
 * un envío que falla no deja basura.
 *
 * Con `publicLink` (comprobante de la reserva, v237): guarda primero en R2
 * con `publicUntil` y manda el link propio (`/d/...`), así Meta lo baja de
 * Andes y no de Chakra. El texto se arma con ese link (`publicLink.caption`)
 * para que el cliente lo tenga aunque el adjunto no le llegue. Si el envío
 * falla, se borra lo guardado.
 */
export async function sendMediaMessage(
  conversationId: string,
  file: { buffer: Buffer; mimeType: string; filename: string },
  caption: string | undefined,
  userId: string,
  userName: string,
  publicLink?: { until: Date; caption: (url: string) => string },
  replyToMessageId?: string,
) {
  const conversation = await requireOpenWindow(conversationId);
  const account = await requireAccount();
  const replyToWaId = await resolveReplyTo(conversationId, replyToMessageId);
  const { waType, kind } = classifyOutboundAttachment(file.mimeType);

  const id = randomUUID();
  const key = `whatsapp/${id}.${extensionForMime(file.mimeType)}`;
  const mediaData = { id, storageKey: key, mimeType: file.mimeType, kind, fileName: file.filename.slice(0, 200) };

  let mediaUrl: string;
  let body = caption;
  if (publicLink) {
    await storage().put(key, file.buffer, file.mimeType);
    await prisma.whatsAppMedia.create({ data: { ...mediaData, publicUntil: publicLink.until } });
    mediaUrl = publicMediaUrl(id, file.filename);
    body = publicLink.caption(mediaUrl);
  } else {
    ({ mediaUrl } = await uploadMedia(account, file));
  }

  let waMessageId: string;
  try {
    ({ waMessageId } = await sendMediaByLink(account, conversation.phoneE164, {
      waType,
      mediaUrl,
      caption: body,
      filename: file.filename,
    }, replyToWaId));
  } catch (err) {
    if (publicLink) {
      await prisma.whatsAppMedia.delete({ where: { id } }).catch(() => undefined);
      await storage().delete(key).catch(() => undefined);
    }
    throw err;
  }

  if (!publicLink) await storage().put(key, file.buffer, file.mimeType);

  const now = new Date();
  await prisma.$transaction([
    ...(publicLink ? [] : [prisma.whatsAppMedia.create({ data: mediaData })]),
    prisma.whatsAppMessage.create({
      data: {
        conversationId,
        waMessageId,
        direction: "out",
        body: body || null,
        mediaId: id,
        sentById: userId,
        sentByName: userName,
        replyToWaId,
      },
    }),
    prisma.whatsAppConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: now, lastOutboundAt: now, ...ALERT_ATTENDED },
    }),
  ]);
}

/** Retoma la conversación con una plantilla aprobada — la única forma fuera de la ventana de 24hs. */
export async function reopenWithTemplate(
  conversationId: string,
  templateId: string,
  variables: string[],
  userId: string,
  userName: string,
) {
  const [conversation, template] = await Promise.all([
    prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: conversationId } }),
    prisma.whatsAppTemplate.findUniqueOrThrow({ where: { id: templateId } }),
  ]);
  if (template.status !== "APPROVED") {
    throw new Error("Esa plantilla todavía no está aprobada por Meta.");
  }
  if (variables.length !== template.variableCount) {
    throw new Error(`La plantilla espera ${template.variableCount} variable(s), se recibieron ${variables.length}.`);
  }

  const account = await requireAccount();
  const { waMessageId } = await sendTemplateMessage(
    account,
    conversation.phoneE164,
    { name: template.name, language: template.language },
    variables,
  );

  const now = new Date();
  await prisma.$transaction([
    prisma.whatsAppMessage.create({
      data: {
        conversationId,
        waMessageId,
        direction: "out",
        body: null,
        sentById: userId,
        sentByName: userName,
        viaTemplate: true,
        templateName: template.name,
      },
    }),
    prisma.whatsAppConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: now, lastOutboundAt: now, ...ALERT_ATTENDED },
    }),
  ]);
}
