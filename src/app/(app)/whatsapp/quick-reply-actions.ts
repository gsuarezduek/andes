"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { prisma } from "@/lib/prisma";
import { normalizeShortcut } from "@/lib/whatsapp/quick-reply-match";
import { addBaseQuickReplies, listQuickReplies, type QuickReplyOption } from "@/lib/whatsapp/quick-replies";
import { getTemplateContext } from "@/lib/whatsapp/template-values";
import { applyReplacements, detectFixedAmounts, type FixedAmountProposal, type TemplateContext } from "@/lib/whatsapp/template-vars";

export type QuickReplyActionState = { error?: string; reply?: QuickReplyOption };

const SELECT = { id: true, shortcut: true, text: true } as const;

function readFields(formData: FormData): { shortcut: string; text: string; error?: string } {
  const shortcut = normalizeShortcut(String(formData.get("shortcut") ?? ""));
  const text = String(formData.get("text") ?? "").trim();
  if (!shortcut) return { shortcut, text, error: 'Elegí un atajo (ej. "horario").' };
  if (!text) return { shortcut, text, error: "Escribí el texto de la plantilla." };
  return { shortcut, text };
}

/** Cualquiera puede crear plantillas — son de todo el equipo, mismo criterio que las notas. */
export async function createQuickReply(
  _prev: QuickReplyActionState,
  formData: FormData,
): Promise<QuickReplyActionState> {
  const user = await requireUser();
  const { shortcut, text, error } = readFields(formData);
  if (error) return { error };

  const existing = await prisma.whatsAppQuickReply.findUnique({ where: { shortcut } });
  if (existing) return { error: `Ya existe una plantilla con el atajo "/${shortcut}".` };

  const created = await prisma.whatsAppQuickReply.create({
    data: { shortcut, text, createdById: user.id, createdByName: displayName(user) },
    select: SELECT,
  });
  revalidatePath("/whatsapp");
  return { reply: created };
}

/** Ligada con `.bind(null, id)` desde el form de edición. */
export async function updateQuickReply(
  id: string,
  _prev: QuickReplyActionState,
  formData: FormData,
): Promise<QuickReplyActionState> {
  await requireUser();
  const { shortcut, text, error } = readFields(formData);
  if (error) return { error };

  const clash = await prisma.whatsAppQuickReply.findUnique({ where: { shortcut } });
  if (clash && clash.id !== id) return { error: `Ya existe una plantilla con el atajo "/${shortcut}".` };

  const updated = await prisma.whatsAppQuickReply.update({ where: { id }, data: { shortcut, text }, select: SELECT });
  revalidatePath("/whatsapp");
  return { reply: updated };
}

export async function deleteQuickReply(id: string) {
  await requireUser();
  await prisma.whatsAppQuickReply.delete({ where: { id } });
  revalidatePath("/whatsapp");
}

/** Suma las plantillas base que falten (requisitos, pagos, seguro…). Devuelve la lista completa. */
export async function loadBaseQuickReplies(): Promise<{ error?: string; replies?: QuickReplyOption[] }> {
  const user = await requireUser();
  try {
    const replies = await addBaseQuickReplies({ id: user.id, name: displayName(user) });
    revalidatePath("/whatsapp");
    return { replies };
  } catch (err) {
    console.error("load base quick replies failed", err);
    return { error: "No se pudieron agregar. Probá de nuevo." };
  }
}

export type FixedAmountReviewItem = { replyId: string; shortcut: string; text: string; proposals: FixedAmountProposal[] };

/**
 * Revisión de montos fijos: cada plantilla con "$ 27.500", "10%" o un dato
 * viejo (`{franquicia}`), con la variable que hoy vale lo mismo. No cambia
 * nada; lo aplica `applyFixedAmounts` con lo que la persona apruebe.
 */
export async function reviewFixedAmounts(): Promise<{ error?: string; items?: FixedAmountReviewItem[]; context?: TemplateContext }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "Solo un administrador puede revisar los montos de las plantillas." };
  const [replies, context] = await Promise.all([listQuickReplies(), getTemplateContext()]);
  const items = replies.flatMap((r) => {
    const proposals = detectFixedAmounts(r.text, context);
    return proposals.length > 0 ? [{ replyId: r.id, shortcut: r.shortcut, text: r.text, proposals }] : [];
  });
  return { items, context };
}

export type FixedAmountChange = {
  replyId: string;
  /** Texto que se revisó: si alguien editó la plantilla mientras tanto, no se toca. */
  text: string;
  replacements: { start: number; original: string; key: string }[];
};

export async function applyFixedAmounts(
  changes: FixedAmountChange[],
): Promise<{ error?: string; replies?: QuickReplyOption[]; applied?: number; skipped?: string[] }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "Solo un administrador puede cambiar los montos de las plantillas." };
  const context = await getTemplateContext();
  const known = new Set(context.variables.map((v) => v.key));
  const skipped: string[] = [];
  let applied = 0;
  for (const change of changes) {
    const reply = await prisma.whatsAppQuickReply.findUnique({ where: { id: change.replyId }, select: SELECT });
    if (!reply) continue;
    const valid = change.replacements.filter((r) => known.has(r.key));
    const next = reply.text === change.text ? applyReplacements(reply.text, valid) : null;
    if (next == null) {
      skipped.push(reply.shortcut);
      continue;
    }
    if (next === reply.text) continue;
    await prisma.whatsAppQuickReply.update({ where: { id: reply.id }, data: { text: next } });
    applied += valid.length;
  }
  revalidatePath("/whatsapp");
  return { replies: await listQuickReplies(), applied, skipped };
}
