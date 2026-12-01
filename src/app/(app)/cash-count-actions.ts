"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { getCashCountBalanceArs } from "@/lib/cash-count-queries";
import { roundCents } from "@/lib/cash-count";

const submitSchema = z.object({
  /** El saldo en pesos que vio quien arquea: si cambió mientras contaba, se le pide que mire de nuevo. */
  seen: z.number(),
  /** null = "Coincide"; si no, los pesos que contó. */
  counted: z.number().min(0).max(1_000_000_000_000).nullable(),
  note: z.string().trim().max(1000).optional(),
});

function revalidateCashCount() {
  revalidatePath("/");
  revalidatePath("/caja/saldos/[id]", "page");
}

/**
 * Arqueo de efectivo desde el Home (cualquier rol): guarda el saldo de
 * efectivo en pesos que calcula Andes en este momento
 * (`getCashCountBalanceArs`, el mismo de Caja → Saldos) y, si no coincide, lo contado.
 * El saldo se recalcula acá (no se confía en el del cliente): si cambió desde
 * que se cargó la tarjeta (alguien cargó un movimiento), no se guarda nada y
 * se avisa para que vuelva a contar contra el número nuevo.
 */
export async function submitCashCount(input: {
  seen: number;
  counted: number | null;
  note?: string;
}): Promise<{ error?: string; stale?: boolean }> {
  const user = await requireUser();
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisá los montos." };
  const { seen, counted, note } = parsed.data;

  const expected = roundCents(await getCashCountBalanceArs(hasFinanceAccess(user.role, user.owner)));
  if (expected !== roundCents(seen)) {
    revalidateCashCount();
    return {
      error: "El saldo cambió mientras contabas (alguien cargó un movimiento). Revisá el monto nuevo y volvé a marcar.",
      stale: true,
    };
  }

  const finalCounted = counted != null ? roundCents(counted) : expected;
  const matches = finalCounted === expected;
  if (counted != null && matches) {
    return { error: "El monto que cargaste es igual al de Andes: si está bien, tocá «Coincide»." };
  }

  await prisma.cashCount.create({
    data: {
      countedById: user.id,
      countedByName: displayName(user),
      matches,
      expectedArs: expected,
      countedArs: finalCounted,
      // Solo se arquean pesos (pedido del dueño): los dólares quedan en 0.
      expectedUsd: 0,
      countedUsd: 0,
      note: note || null,
    },
  });
  revalidateCashCount();
  return {};
}

/** Un admin marca revisado un arqueo con diferencia: deja de figurar como alerta en el Home. */
export async function reviewCashCount(id: string, reviewNote: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "No tenés permiso para revisar arqueos." };
  const note = reviewNote.trim().slice(0, 1000);

  const { count } = await prisma.cashCount.updateMany({
    where: { id, matches: false, reviewedAt: null },
    data: {
      reviewedAt: new Date(),
      reviewedById: user.id,
      reviewedByName: displayName(user),
      reviewNote: note || null,
    },
  });
  if (count === 0) return { error: "Ese arqueo ya estaba revisado." };
  revalidateCashCount();
  return {};
}
