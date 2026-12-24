import "server-only";
import type { WhatsAppBotConfig, WhatsAppConversation, WhatsAppMessage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getBotGeneralConditions } from "@/lib/whatsapp/bot/general-conditions";
import { buildKnowledgeBlock } from "@/lib/whatsapp/bot/knowledge";
import { findRentalContext, formatRentalContextLine, todayContextLine } from "@/lib/whatsapp/bot/rental-context";
import { checkAvailability } from "@/lib/whatsapp/bot/availability";
import { findMyReservations } from "@/lib/whatsapp/bot/my-reservations";
import { getBotPriceList } from "@/lib/whatsapp/bot/price-list";
import { createBookingLink } from "@/lib/booking-links/create";
import { getTemplateContext } from "@/lib/whatsapp/template-values";
import { fillBotTexts, logBotVariableMisses } from "@/lib/whatsapp/bot/variables";
import type { generateBotReply, TranscriptTurn } from "@/lib/whatsapp/bot/reply";
import { clientTurnText, type TurnMedia } from "@/lib/whatsapp/attachments/turn";
import { quoteText } from "@/lib/whatsapp/reply-quote";

export const TRANSCRIPT_LIMIT = 20;

type Message = Pick<WhatsAppMessage, "direction" | "body"> &
  Partial<Pick<WhatsAppMessage, "waMessageId" | "replyToWaId">> & { media?: TurnMedia | null };

/** Para leer los mensajes con lo que la IA leyó de cada adjunto (v175). */
export const TRANSCRIPT_MEDIA_INCLUDE = {
  media: { select: { kind: true, mimeType: true, fileName: true, analysis: true } },
} as const;

/**
 * La charla en el formato del modelo. Los salientes sin texto no aportan
 * nada. Los adjuntos del cliente van como lo que leyó la IA (fotos y PDF) o
 * como un aviso de que no se pueden abrir (audios, videos); un comprobante
 * todavía sin contestar trae la respuesta sugerida.
 */
export function toTranscript(messages: Message[], now: Date = new Date()): TranscriptTurn[] {
  const lastOut = messages.map((m) => m.direction).lastIndexOf("out");
  const byWaId = new Map(messages.flatMap((m) => (m.waMessageId ? [[m.waMessageId, m] as const] : [])));
  return messages.flatMap((m, i): TranscriptTurn[] => {
    if (m.direction === "in") {
      const text = clientTurnText(m, { suggestReply: i > lastOut, now });
      return [{ role: "user", content: `${quotedPrefix(m, byWaId)}${text}` }];
    }
    return m.body ? [{ role: "assistant", content: m.body }] : [];
  });
}

/**
 * v240: el cliente respondió citando un mensaje ("Responder" de WhatsApp).
 * Solo si el citado está en lo que ve la IA; si no, no hay nada útil que decir.
 */
function quotedPrefix(m: Message, byWaId: Map<string, Message>): string {
  const quoted = m.replyToWaId ? byWaId.get(m.replyToWaId) : undefined;
  if (!quoted) return "";
  const whose = quoted.direction === "out" ? "a nuestro mensaje" : "a su mensaje";
  return `[Responde ${whose}: «${quoteText({ ...quoted, media: quoted.media ?? null })}»]\n`;
}

/**
 * Todo lo que la IA necesita para contestar un chat puntual: instrucciones,
 * políticas, condiciones, la reserva del cliente y las herramientas. Lo usan el
 * bot y el borrador que revisa el operador.
 */
export async function buildReplyInput(
  config: WhatsAppBotConfig,
  conversation: Pick<WhatsAppConversation, "id" | "phoneE164" | "customerId">,
  transcript: TranscriptTurn[],
  /** El bot ofrece el link de reserva (v172); el borrador con IA no, porque el operador todavía no lo mandó. */
  options: { bookingLinks?: boolean } = {},
): Promise<Parameters<typeof generateBotReply>[0]> {
  const [knowledgeBlock, rental, customer, conditions, priceList, templateContext] = await Promise.all([
    buildKnowledgeBlock(),
    findRentalContext(conversation.phoneE164),
    conversation.customerId ? prisma.customer.findUnique({ where: { id: conversation.customerId } }) : null,
    getBotGeneralConditions(),
    getBotPriceList(),
    // Sin la conversación: los valores de hoy, iguales para todos los chats,
    // así las políticas (bloque cacheado) no rompen el caché entre chats.
    getTemplateContext(),
  ]);
  const { policies, examples, missing } = fillBotTexts(
    {
      policies: config.policies as { topic: string; text: string }[],
      examples: config.examples as { question: string; answer: string }[],
    },
    templateContext,
  );
  logBotVariableMisses(missing, `chat ${conversation.id}`);
  return {
    config: {
      prompt: config.prompt,
      blockedWords: config.blockedWords as string[],
      escalationWords: config.escalationWords as string[],
      examples,
      model: config.model,
    },
    knowledgeBlock,
    conditions,
    priceList,
    policies,
    contextLine: [
      customer?.name ? `El cliente se llama ${customer.name}.` : "Todavía no se sabe el nombre del cliente.",
      formatRentalContextLine(rental) ?? "No tiene ningún alquiler activo o reservado registrado en el sistema.",
      todayContextLine(),
    ].join(" "),
    transcript,
    // El teléfono de la reserva SIEMPRE es el de esta conversación — nunca un
    // parámetro que el modelo pueda controlar (ver my-reservations.ts).
    tools: {
      checkAvailability: (i) => checkAvailability(i, { conversationId: conversation.id }),
      getMyReservations: (i) => findMyReservations({ phoneE164: conversation.phoneE164, ...i }),
      // El chat del link es SIEMPRE esta conversación, nunca un dato del modelo.
      ...(options.bookingLinks
        ? { createBookingLink: (i) => createBookingLink(i, { conversationId: conversation.id, isTest: false }) }
        : {}),
    },
    bookingLinkMinutes: config.bookingLinkMinutes,
  };
}
