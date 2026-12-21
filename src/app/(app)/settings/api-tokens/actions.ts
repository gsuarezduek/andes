"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { getActorPerm } from "@/lib/user-access";
import { hasAdminAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { API_SCOPES, generateApiToken } from "@/lib/api/token-format";

/** Quién puede crear o revocar tokens: acceso admin real (no un "Ver como…" de menor rango). */
async function requireTokenAdmin() {
  const user = await requireUser();
  const actor = await getActorPerm(user);
  if (!actor || !hasAdminAccess(actor.role)) return null;
  return user;
}

/**
 * Crea un token para el usuario actual (v165). Siempre lee; con `cashWrite`
 * además carga ingresos y egresos de Caja (v167) y con `pricingWrite` carga y
 * publica los precios en USD de la web (v268). Devuelve el token en claro
 * una sola vez: en la base queda solo el hash.
 */
export async function createApiToken(
  name: string,
  options: { cashWrite?: boolean; pricingWrite?: boolean } = {},
): Promise<{ token?: string; error?: string }> {
  const user = await requireTokenAdmin();
  if (!user) return { error: "Solo un administrador puede crear tokens." };
  const label = name.trim().slice(0, 80);
  if (!label) return { error: "Poné un nombre para reconocerlo (ej. «Rutina de Caja»)." };

  const { token, hash, prefix } = generateApiToken();
  const scopes: string[] = [
    API_SCOPES.read,
    ...(options.cashWrite ? [API_SCOPES.cashWrite] : []),
    ...(options.pricingWrite ? [API_SCOPES.pricingWrite] : []),
  ];
  await prisma.apiToken.create({
    data: { name: label, tokenHash: hash, tokenPrefix: prefix, userId: user.id, userName: displayName(user), scopes },
  });
  revalidatePath("/settings/api-tokens");
  return { token };
}

/** Revoca un token (no se borra: queda en la lista como revocado). Cualquier admin puede revocar cualquiera. */
export async function revokeApiToken(id: string): Promise<{ error?: string }> {
  const user = await requireTokenAdmin();
  if (!user) return { error: "Solo un administrador puede revocar tokens." };
  const result = await prisma.apiToken.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date(), revokedByName: displayName(user) },
  });
  if (result.count === 0) return { error: "El token no existe o ya estaba revocado." };
  revalidatePath("/settings/api-tokens");
  return {};
}
