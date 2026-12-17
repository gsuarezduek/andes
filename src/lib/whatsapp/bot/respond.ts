/**
 * Orquesta la respuesta automática a un mensaje entrante. Se llama
 * fire-and-forget desde el webhook (`after()`, no bloquea el ack rápido que
 * espera Chakra/Meta) apenas se persiste el mensaje del cliente.
 */
import "server-only";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/whatsapp/phone";
import { sendBotTextMessage } from "@/lib/whatsapp/send";
import { generateBotReply } from "@/lib/whatsapp/bot/reply";
import { recordLlmUsage } from "@/lib/llm-usage/record";
import { buildReplyInput, toTranscript, TRANSCRIPT_LIMIT, TRANSCRIPT_MEDIA_INCLUDE } from "@/lib/whatsapp/bot/context";
import { findMatch } from "@/lib/whatsapp/bot/security";
import { isWithinBotSchedule } from "@/lib/whatsapp/bot/schedule";
import { botGate } from "@/lib/whatsapp/bot/gate";
import { applyAutoStatus } from "@/lib/whatsapp/conversations";
import { directReceiptReply } from "@/lib/whatsapp/attachments/turn";
import { isInternalChat } from "@/lib/whatsapp/categories";
import { linkAccountContact } from "@/lib/whatsapp/account-contacts";

const DEFAULT_HANDOFF_MESSAGE =
  "Gracias por escribirnos. Ya le paso tu consulta a alguien del equipo para que te ayude en breve.";

export async function maybeRespondWithBot(conversationId: string): Promise<void> {
  const config = await prisma.whatsAppBotConfig.findUnique({ where: { id: 1 } });
  if (!config) return;

  const found = await prisma.whatsAppConversation.findUnique({ where: { id: conversationId } });
  if (!found) return;
  // El teléfono de un proveedor o asociado de Caja lo vuelve interno (v241).
  const conversation = await linkAccountContact(found);

  // Quién contesta y cuándo: ver `botGate`. Los teléfonos de entrenamiento
  // ignoran el horario y `onlyNewConversations` (probar a cualquier hora); un
  // chat delegado a mano ("Bot a cargo", v185) ignora además el apagado de
  // toda la cuenta. Fuera de horario el mensaje queda para el equipo y no se
  // contesta después al entrar en horario.
  const gate = botGate({
    globalEnabled: config.enabled,
    botEnabled: conversation.botEnabled,
    delegated: conversation.botDelegatedAt != null,
    internal: isInternalChat(conversation),
    trainingPhone: (config.trainingPhones as string[]).some(
      (p) => normalizePhone(p) === normalizePhone(conversation.phoneE164),
    ),
    withinSchedule: isWithinBotSchedule(config, new Date()),
    onlyNewConversations: config.onlyNewConversations,
  });
  if (gate === "skip") return;

  // Un humano ya intervino en esta conversación puntual (desde Andes o a
  // mano desde la app/WhatsApp Web): el bot no vuelve a meterse aunque nadie
  // haya tocado el toggle a mano.
  if (gate === "check_human") {
    const humanReplied = await prisma.whatsAppMessage.findFirst({
      where: { conversationId, OR: [{ sentById: { not: null } }, { sentViaApp: true }] },
    });
    if (humanReplied) return;
  }

  const messages = await prisma.whatsAppMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    take: TRANSCRIPT_LIMIT,
    include: TRANSCRIPT_MEDIA_INCLUDE,
  });
  messages.reverse(); // orden cronológico

  // v238: si lo último ya es nuestro, alguien contestó mientras este turno
  // esperaba (la lectura de un adjunto tarda, otro mensaje del cliente ya
  // tuvo respuesta, una persona escribió): no hay nada que contestar. Además,
  // una charla que termina en un turno nuestro la rechazan los modelos nuevos
  // ("does not support assistant message prefill").
  if (messages.at(-1)?.direction !== "in") return;

  const lastClientText = messages.filter((m) => m.direction === "in").at(-1)?.body ?? "";
  const escalationWords = config.escalationWords as string[];
  const preMatch = findMatch(lastClientText, escalationWords);
  if (preMatch) {
    await handoff(conversationId, config.handoffMessage, {
      trigger: "escalation_word",
      reason: `El mensaje del cliente contiene: "${preMatch}".`,
      clientMessage: lastClientText,
    });
    return;
  }

  // Un comprobante solo (v179): el texto aprobado, sin pasar por el modelo.
  const lastOut = messages.map((m) => m.direction).lastIndexOf("out");
  const receiptReply = directReceiptReply(messages.slice(lastOut + 1), { escalationWords, now: new Date() });
  if (receiptReply?.trim()) {
    await sendBotTextMessage(conversationId, receiptReply);
    return;
  }

  const transcript = toTranscript(messages);
  if (transcript.length === 0) return;
  // La API espera que la charla empiece con un turno del cliente (mismo arreglo que draft.ts).
  if (transcript[0].role === "assistant") transcript.unshift({ role: "user", content: "[La charla la iniciamos nosotros.]" });

  const input = await buildReplyInput(config, conversation, transcript, { bookingLinks: true });

  let result;
  try {
    result = await generateBotReply({ ...input, recordUsage: (model, usage) => recordLlmUsage("whatsapp_bot", model, usage) });
  } catch (err) {
    // Best-effort: si Claude falla, no se manda nada — la conversación queda
    // como cualquier mensaje entrante sin responder, un humano la ve en el inbox.
    console.error("whatsapp bot: generateBotReply failed", err);
    return;
  }

  if (result.escalate) {
    await handoff(conversationId, config.handoffMessage, {
      trigger: result.escalateTrigger ?? "confidence",
      reason: result.escalateReason,
      clientMessage: lastClientText,
    });
    return;
  }

  // v238: una respuesta vacía no se manda (Chakra la rechaza con "text.body is required").
  if (!result.reply?.trim()) {
    console.warn(`whatsapp bot: respuesta vacía en ${conversationId}, no se manda nada`);
    return;
  }
  await sendBotTextMessage(conversationId, result.reply);

  // Reglas automáticas de etiquetas (v175). Solo prenden: nunca retroceden el
  // estado ni apagan alertas desde acá. "Cotizado" lo marca el envío si la
  // respuesta trae un precio (send.ts).
  if (result.outcome === "client_accepted" || result.bookingLinkCreated) {
    await applyAutoStatus(conversationId, "to_confirm").catch((err) => {
      console.error("whatsapp bot: to_confirm rule failed", err);
    });
  }
  if (result.outcome === "awaiting_client" && !isInternalChat(conversation)) {
    // El seguimiento del bot no pisa uno pedido por el equipo (un comprobante a verificar).
    await prisma.whatsAppConversation
      .updateMany({ where: { id: conversationId, followUpByTeam: false }, data: { followUpAt: new Date() } })
      .catch((err) => console.error("whatsapp bot: follow-up failed", err));
  }
}

async function handoff(
  conversationId: string,
  handoffMessage: string | null,
  escalation: { trigger: string; reason: string | null; clientMessage: string },
) {
  await sendBotTextMessage(conversationId, handoffMessage || DEFAULT_HANDOFF_MESSAGE).catch((err) => {
    console.error("whatsapp bot: handoff message failed to send", err);
  });
  await prisma.$transaction([
    prisma.whatsAppConversation.update({
      where: { id: conversationId },
      data: { botEnabled: false, botDelegatedAt: null, transferredAt: new Date() },
    }),
    prisma.whatsAppBotEscalation.create({
      data: {
        conversationId,
        trigger: escalation.trigger,
        reason: escalation.reason,
        clientMessage: escalation.clientMessage || null,
      },
    }),
  ]);
}
