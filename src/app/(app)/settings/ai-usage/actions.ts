"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { encrypt } from "@/lib/encryption";
import { clearLlmKeyCache, verifyAnthropicKey } from "@/lib/llm-key";
import { displayName } from "@/lib/user-display";

export type LlmKeyActionState = { error?: string; saved?: boolean } | null;

/** Solo el propietario real (con "Ver como…" activo, `owner` viene en false). */
async function requireOwner() {
  const user = await getSessionUser();
  return user?.owner ? user : null;
}

function refresh() {
  clearLlmKeyCache();
  revalidatePath("/settings/ai-usage");
  revalidatePath("/settings");
}

export async function saveLlmKey(_prev: LlmKeyActionState, formData: FormData): Promise<LlmKeyActionState> {
  const user = await requireOwner();
  if (!user) return { error: "Solo el propietario puede cambiar la clave de la IA." };

  const key = String(formData.get("apiKey") ?? "").replace(/\s+/g, "");
  if (!key) return { error: "Pegá la clave." };
  if (!key.startsWith("sk-ant-")) return { error: "No parece una clave de Anthropic: empieza con «sk-ant-»." };

  const verifyError = await verifyAnthropicKey(key);
  if (verifyError) return { error: verifyError };

  const data = {
    apiKeyEnc: encrypt(key),
    apiKeyLast4: key.slice(-4),
    updatedById: user.id,
    updatedByName: displayName(user),
  };
  await prisma.llmSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  refresh();
  return { saved: true };
}

export async function removeLlmKey(): Promise<{ error?: string }> {
  const user = await requireOwner();
  if (!user) return { error: "Solo el propietario puede cambiar la clave de la IA." };

  const data = { apiKeyEnc: null, apiKeyLast4: null, updatedById: user.id, updatedByName: displayName(user) };
  await prisma.llmSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  refresh();
  return {};
}
