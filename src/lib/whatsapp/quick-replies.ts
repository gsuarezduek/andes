import "server-only";
import { prisma } from "@/lib/prisma";
import { getBotGeneralConditions } from "@/lib/whatsapp/bot/general-conditions";
import { BASE_QUICK_REPLIES, fillQuickReply } from "@/lib/whatsapp/quick-reply-base";

/** `text` es lo que se edita; `filled`, lo que se inserta en el mensaje (con los `{datos}` de hoy). */
export type QuickReplyOption = { id: string; shortcut: string; text: string; filled: string };

/** Todas las plantillas rápidas — la lista suele ser chica (unas pocas decenas), se trae completa. */
export async function listQuickReplies(): Promise<QuickReplyOption[]> {
  const [replies, conditions] = await Promise.all([
    prisma.whatsAppQuickReply.findMany({
      orderBy: { shortcut: "asc" },
      select: { id: true, shortcut: true, text: true },
    }),
    getBotGeneralConditions(),
  ]);
  return replies.map((r) => ({ ...r, filled: fillQuickReply(r.text, conditions) }));
}

export async function withFilled(reply: { id: string; shortcut: string; text: string }): Promise<QuickReplyOption> {
  return { ...reply, filled: fillQuickReply(reply.text, await getBotGeneralConditions()) };
}

/** Agrega las plantillas base que falten. Las que ya existen (mismo atajo) no se tocan. */
export async function addBaseQuickReplies(user: { id: string; name: string }): Promise<QuickReplyOption[]> {
  await prisma.whatsAppQuickReply.createMany({
    data: BASE_QUICK_REPLIES.map((r) => ({ ...r, createdById: user.id, createdByName: user.name })),
    skipDuplicates: true,
  });
  return listQuickReplies();
}
