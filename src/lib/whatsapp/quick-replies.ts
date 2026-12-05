import "server-only";
import { prisma } from "@/lib/prisma";
import { hasAdminAccess, type Role } from "@/lib/user-permissions";
import { BASE_QUICK_REPLIES } from "@/lib/whatsapp/quick-reply-base";
import { getTemplateContext } from "@/lib/whatsapp/template-values";
import { EMPTY_TEMPLATE_CONTEXT, type TemplateContext } from "@/lib/whatsapp/template-vars";

/**
 * `text` es la plantilla tal cual, con sus `{{variables}}`. Se completan en el
 * compositor al insertarla (`fillTemplate`), con los valores del chat
 * (`getTemplateContext`): así la fecha de la consulta decide la tarifa.
 */
export type QuickReplyOption = { id: string; shortcut: string; text: string };

/** Lo que necesita el compositor de un chat: plantillas, valores de sus variables y si puede revisar montos. */
export type QuickReplySetup = { replies: QuickReplyOption[]; context: TemplateContext; canReview: boolean };

export const NO_QUICK_REPLIES: QuickReplySetup = { replies: [], context: EMPTY_TEMPLATE_CONTEXT, canReview: false };

export async function getQuickReplySetup(conversationId: string, role: Role): Promise<QuickReplySetup> {
  const [replies, context] = await Promise.all([listQuickReplies(), getTemplateContext(conversationId)]);
  return { replies, context, canReview: hasAdminAccess(role) };
}

/** Todas las plantillas rápidas — la lista suele ser chica (unas pocas decenas), se trae completa. */
export async function listQuickReplies(): Promise<QuickReplyOption[]> {
  return prisma.whatsAppQuickReply.findMany({
    orderBy: { shortcut: "asc" },
    select: { id: true, shortcut: true, text: true },
  });
}

/** Agrega las plantillas base que falten. Las que ya existen (mismo atajo) no se tocan. */
export async function addBaseQuickReplies(user: { id: string; name: string }): Promise<QuickReplyOption[]> {
  await prisma.whatsAppQuickReply.createMany({
    data: BASE_QUICK_REPLIES.map((r) => ({ ...r, createdById: user.id, createdByName: user.name })),
    skipDuplicates: true,
  });
  return listQuickReplies();
}
