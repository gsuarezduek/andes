"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { normalizeContractInput, sameContract } from "@/lib/contract-text";
import { defaultRoomContractFields } from "@/lib/rooms/check-in";
import type { SaveContractState } from "../contract/actions";

/**
 * Guarda una versión nueva de las condiciones de hospedaje. Nunca pisa la
 * anterior: cada ficha de ingreso apunta a la versión que firmó el huésped.
 */
export async function saveRoomContract(_prev: SaveContractState, formData: FormData): Promise<SaveContractState> {
  const user = await requireAdmin();
  const str = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : "";
  };
  const parsed = normalizeContractInput({
    esTitle: str("esTitle"),
    esBody: str("esBody"),
    enTitle: str("enTitle"),
    enBody: str("enBody"),
  });
  if (!parsed.ok) return { error: parsed.error.replace("del contrato", "de las condiciones") };

  const current = await prisma.roomContractVersion.findFirst({
    orderBy: { createdAt: "desc" },
    select: { esTitle: true, esBody: true, enTitle: true, enBody: true },
  });
  if (sameContract(parsed.value, current ?? defaultRoomContractFields())) return { unchanged: true };

  await prisma.roomContractVersion.create({
    data: { ...parsed.value, createdById: user.id, createdByName: displayName(user) },
  });
  revalidatePath("/settings/room-contract");
  redirect("/settings/room-contract?saved=1");
}
