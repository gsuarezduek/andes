/**
 * Chats de proveedores y asociados (v241): el teléfono de WhatsApp cargado en
 * su cuenta de Caja (`PaymentMethod.whatsappPhone`) marca el chat como interno
 * sin que nadie lo etiquete a mano. Asociado (empleado/socio) → «Equipo»,
 * proveedor → «Proveedor», los dos como elegidos a mano (`categoryManual`),
 * así que es un chat interno (`isInternalChat`, v231).
 *
 * Solo pisa un tema que no eligió una persona: si alguien le pone otro tema a
 * mano, queda el suyo. Con «Que lo elija la IA» vuelve a mandar la cuenta.
 */
import "server-only";
import type { WhatsAppCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { phoneDigitForms } from "@/lib/whatsapp/phone";
import { setCategories } from "@/lib/whatsapp/conversations";

export type AccountContact = {
  /** Cuenta principal (la página de Caja es la de la principal). */
  id: string;
  name: string;
  ownership: "associate" | "provider";
  category: WhatsAppCategory;
  href: string;
};

const digitsOnly = (phone: string) => phone.replace(/\D/g, "");

/** Menos dígitos que esto no es un teléfono (un "-" o un interno cargado por error). */
const MIN_DIGITS = 8;

/** Teléfono (solo dígitos, tal como se cargó) → cuenta. */
export type AccountContactIndex = Map<string, AccountContact>;

export async function accountContactIndex(): Promise<AccountContactIndex> {
  const accounts = await prisma.paymentMethod.findMany({
    where: { ownership: { in: ["associate", "provider"] }, whatsappPhone: { not: null } },
    orderBy: [{ active: "desc" }, { ordering: "asc" }],
    select: {
      id: true,
      name: true,
      ownership: true,
      whatsappPhone: true,
      parent: { select: { id: true, name: true } },
    },
  });
  const index: AccountContactIndex = new Map();
  for (const a of accounts) {
    const digits = digitsOnly(a.whatsappPhone ?? "");
    if (digits.length < MIN_DIGITS || index.has(digits)) continue;
    const principal = a.parent ?? a;
    const ownership = a.ownership === "associate" ? "associate" : "provider";
    index.set(digits, {
      id: principal.id,
      name: principal.name,
      ownership,
      category: ownership === "associate" ? "team" : "vendor",
      href: `/caja/${ownership === "associate" ? "asociados" : "proveedores"}/${principal.id}`,
    });
  }
  return index;
}

/**
 * La cuenta cuyo teléfono es el de este chat. Compara contra todas las formas
 * en que se pudo tipear el número ("+54 9 261…", "0261 15…", "261…").
 */
export function matchAccountContact(phoneE164: string, index: AccountContactIndex): AccountContact | null {
  if (index.size === 0) return null;
  for (const form of phoneDigitForms(phoneE164)) {
    const hit = index.get(form);
    if (hit) return hit;
  }
  return null;
}

export async function findAccountContact(phoneE164: string): Promise<AccountContact | null> {
  return matchAccountContact(phoneE164, await accountContactIndex());
}

type ChatTopic = { id: string; phoneE164: string; category: WhatsAppCategory | null; categoryManual: boolean };

/**
 * Antes de que la IA o el bot miren un chat: si el teléfono es de un
 * proveedor o asociado y el tema no lo eligió una persona, lo pasa a
 * Equipo/Proveedor (con `setCategories`, que apaga las alertas). Devuelve el
 * tema que quedó. `contact`: la cuenta ya buscada (`undefined` = buscarla).
 */
export async function linkAccountContact<T extends ChatTopic>(
  conversation: T,
  known?: AccountContact | null,
): Promise<T> {
  if (conversation.categoryManual) return conversation;
  const contact = known === undefined ? await findAccountContact(conversation.phoneE164) : known;
  if (!contact) return conversation;
  await setCategories([conversation.id], contact.category);
  return { ...conversation, category: contact.category, categoryManual: true };
}

/**
 * Todos los chats de proveedores y asociados que todavía no son internos. Lo
 * corre el cron de `/api/sync` (así se marcan también los chats viejos) y el
 * guardado de Configuración → Medios de pago.
 */
export async function linkAccountContacts(): Promise<number> {
  const index = await accountContactIndex();
  if (index.size === 0) return 0;
  const conversations = await prisma.whatsAppConversation.findMany({
    where: { categoryManual: false },
    select: { id: true, phoneE164: true },
  });
  const byCategory = new Map<WhatsAppCategory, string[]>();
  for (const c of conversations) {
    const contact = matchAccountContact(c.phoneE164, index);
    if (!contact) continue;
    byCategory.set(contact.category, [...(byCategory.get(contact.category) ?? []), c.id]);
  }
  let linked = 0;
  for (const [category, ids] of byCategory) {
    await setCategories(ids, category);
    linked += ids.length;
  }
  return linked;
}
