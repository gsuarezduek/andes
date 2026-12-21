import "server-only";
import { prisma } from "@/lib/prisma";
import { hasLlmKey } from "@/lib/llm-key";
import { generateBotReply } from "@/lib/whatsapp/bot/reply";
import { recordLlmUsage } from "@/lib/llm-usage/record";
import { buildReplyInput, toTranscript, TRANSCRIPT_LIMIT, TRANSCRIPT_MEDIA_INCLUDE } from "@/lib/whatsapp/bot/context";

export type ReplyDraft = { text: string; warning: string | null };

const DRAFT_INSTRUCTIONS = `IMPORTANTE, esto cambia cómo respondés ahora: no le contestás al cliente, escribís un BORRADOR que una persona del equipo va a revisar, corregir y mandar con su nombre. Entonces:
- Escribí como esa persona, en primera persona del plural. No digas que sos un asistente virtual ni que vas a derivar o pasar la consulta: la persona ya está atendiendo.
- Si te falta un dato (un precio, un horario, una decisión del equipo), igual escribí el mensaje y dejá el hueco así: [completar: qué falta]. Nunca inventes el dato.
- Usá escalate=true solo si el tema es delicado (un reclamo, un daño, un cobro discutido, algo legal). También en ese caso escribí en "reply" un mensaje cordial que no prometa ni reconozca nada, y explicá el cuidado en escalateReason.`;

const FOLLOW_UP_TURN =
  "[Nota interna, no es del cliente: el cliente todavía no contestó nuestro último mensaje. Escribí un mensaje breve y amable para retomar la charla.]";

/** Borrador de respuesta para que lo revise el operador. No envía nada ni cambia el chat. */
export async function draftReply(conversationId: string): Promise<ReplyDraft> {
  if (!(await hasLlmKey())) throw new Error("Falta configurar la clave de la IA.");
  const [config, conversation] = await Promise.all([
    prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} }),
    prisma.whatsAppConversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: { createdAt: "desc" }, take: TRANSCRIPT_LIMIT, include: TRANSCRIPT_MEDIA_INCLUDE } },
    }),
  ]);
  const transcript = toTranscript([...(conversation?.messages ?? [])].reverse());
  if (!conversation || transcript.length === 0) throw new Error("Todavía no hay mensajes para responder.");
  // La API espera que la charla empiece con un turno del cliente.
  if (transcript[0].role === "assistant") transcript.unshift({ role: "user", content: "[La charla la iniciamos nosotros.]" });
  if (transcript.at(-1)!.role === "assistant") transcript.push({ role: "user", content: FOLLOW_UP_TURN });

  const input = await buildReplyInput(config, conversation, transcript);
  const result = await generateBotReply({
    ...input,
    contextLine: `${input.contextLine}\n\n${DRAFT_INSTRUCTIONS}`,
    recordUsage: (model, usage) => recordLlmUsage("whatsapp_draft", model, usage),
  });
  const text = result.reply?.trim();
  if (!text) throw new Error(result.escalateReason ?? "La IA no pudo armar una respuesta.");
  return { text, warning: result.escalate ? (result.escalateReason ?? "La IA no está segura de esta respuesta.") : null };
}
