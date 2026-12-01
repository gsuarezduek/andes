"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { getCashCountBalance } from "@/lib/cash-count-queries";
import { roundTotals, sameTotals } from "@/lib/cash-count";

const amount = z.number().min(0).max(1_000_000_000_000);
const totals = z.object({ ars: z.number(), usd: z.number() });

const submitSchema = z.object({
  /** El saldo que vio quien arquea: si cambió mientras contaba, se le pide que mire de nuevo. */
  seen: totals,
  /** null = "Coincide"; si no, lo que contó, por moneda. */
  counted: z.object({ ars: amount, usd: amount }).nullable(),
  note: z.string().trim().max(1000).optional(),
});

function revalidateCashCount() {
  revalidatePath("/");
  revalidatePath("/caja/saldos/[id]", "page");
}

/**
 * Arqueo de efectivo desde el Home (cualquier rol): guarda el saldo de
 * efectivo que calcula Andes en este momento (`getCashCountBalance`, el mismo
 * de Caja → Saldos) y, si no coincide, lo contado.
 * El saldo se recalcula acá (no se confía en el del cliente): si cambió desde
 * que se cargó la tarjeta (alguien cargó un movimiento), no se guarda nada y
 * se avisa para que vuelva a contar contra el número nuevo.
 */
export async function submitCashCount(input: {
  seen: { ars: number; usd: number };
  counted: { ars: number; usd: number } | null;
  note?: string;
}): Promise<{ error?: string; stale?: boolean }> {
  const user = await requireUser();
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisá los montos." };
  const { seen, counted, note } = parsed.data;

  const expected = roundTotals(await getCashCountBalance(hasFinanceAccess(user.role, user.owner)));
  if (!sameTotals(expected, seen)) {
    revalidateCashCount();
    return {
      error: "El saldo cambió mientras contabas (alguien cargó un movimiento). Revisá el monto nuevo y volvé a marcar.",
      stale: true,
    };
  }

  const finalCounted = counted ? roundTotals(counted) : expected;
  const matches = sameTotals(expected, finalCounted);
  if (counted && matches) {
    return { error: "Los montos que cargaste son iguales a los de Andes: si está bien, tocá «Coincide»." };
  }

  await prisma.cashCount.create({
    data: {
      countedById: user.id,
      countedByName: displayName(user),
      matches,
      expectedArs: expected.ars,
      expectedUsd: expected.usd,
      countedArs: finalCounted.ars,
      countedUsd: finalCounted.usd,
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
