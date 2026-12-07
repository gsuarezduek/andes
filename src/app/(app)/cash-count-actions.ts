"use server";

import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { getCashCountBalanceArs, getCashPrincipal } from "@/lib/cash-count-queries";
import { getOwnAccountBalances } from "@/lib/cash";
import { cashCountDiff, roundCents } from "@/lib/cash-count";

const amount = z.number().min(0).max(1_000_000_000_000);

const submitSchema = z.object({
  /** El saldo en pesos que vio quien arquea: si cambió mientras contaba, se le pide que mire de nuevo. */
  seen: z.number(),
  /** null = "Coincide"; si no, los pesos que contó. */
  counted: amount.nullable(),
  note: z.string().trim().max(1000).optional(),
});

function revalidateCashCount() {
  revalidatePath("/");
  revalidatePath("/caja");
  revalidatePath("/caja/saldos/[id]", "page");
}

/** Un ajuste cambia saldos y el resultado de Reportes (cacheado). */
function revalidateAdjustment() {
  revalidateCashCount();
  revalidateTag("reports", "max");
}

/**
 * Arqueo de efectivo desde el Home (cualquier rol): guarda el saldo de
 * efectivo en pesos que calcula Andes en este momento
 * (`getCashCountBalanceArs`, el mismo de Caja → Saldos) y, si no coincide, lo
 * contado. No ajusta nada: una diferencia queda como alerta hasta que un
 * admin la revisa y decide si ajustar (`reviewCashCount`).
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
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);

  const [balance, account] = await Promise.all([
    getCashCountBalanceArs(canSeeFinanceOnly),
    getCashPrincipal(canSeeFinanceOnly),
  ]);
  const expected = roundCents(balance);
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
      source: "home",
      paymentMethodId: account?.id ?? null,
      accountName: account?.name ?? null,
      countedById: user.id,
      countedByName: displayName(user),
      matches,
      expectedArs: expected,
      countedArs: finalCounted,
      // Desde el Home solo se arquean pesos (pedido del dueño): los dólares quedan en 0.
      expectedUsd: 0,
      countedUsd: 0,
      note: note || null,
    },
  });
  revalidateCashCount();
  return {};
}

const reconcileSchema = z.object({
  accountId: z.string().min(1),
  seen: z.object({ ars: z.number(), usd: z.number() }),
  /** null = "Coincide". */
  counted: z.object({ ars: amount, usd: amount }).nullable(),
  note: z.string().trim().max(1000).optional(),
});

/**
 * Arqueo/conciliación desde la página de una cuenta propia (Caja → Saldos →
 * cuenta), solo admins (v157). Si coincide, queda registrado. Si no, el admin
 * ya decidió que lo real es lo contado: se guarda con el ajuste aplicado
 * (contado − esperado) y revisado, así el saldo pasa a lo contado sin generar
 * alerta. Mismo control de saldo cambiado que el Home, en las dos monedas.
 */
export async function submitAccountReconciliation(input: {
  accountId: string;
  seen: { ars: number; usd: number };
  counted: { ars: number; usd: number } | null;
  note?: string;
}): Promise<{ error?: string; stale?: boolean }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "No tenés permiso para controlar saldos." };
  const parsed = reconcileSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisá los montos." };
  const { accountId, seen, counted, note } = parsed.data;

  const account = (await getOwnAccountBalances(hasFinanceAccess(user.role, user.owner))).find((a) => a.id === accountId);
  if (!account) return { error: "No se encontró la cuenta." };

  const expected = { ars: roundCents(account.balance.ars), usd: roundCents(account.balance.usd) };
  if (expected.ars !== roundCents(seen.ars) || expected.usd !== roundCents(seen.usd)) {
    revalidateCashCount();
    return {
      error: "El saldo cambió mientras controlabas (alguien cargó un movimiento). Revisá el monto nuevo y volvé a marcar.",
      stale: true,
    };
  }

  const finalCounted = counted ? { ars: roundCents(counted.ars), usd: roundCents(counted.usd) } : expected;
  const diff = cashCountDiff(expected, finalCounted);
  const matches = diff.ars === 0 && diff.usd === 0;
  if (counted && matches) {
    return { error: "Lo que cargaste es igual al saldo de Andes: si está bien, tocá «Coincide»." };
  }

  const now = new Date();
  const name = displayName(user);
  await prisma.cashCount.create({
    data: {
      source: "account",
      paymentMethodId: account.id,
      accountName: account.name,
      countedById: user.id,
      countedByName: name,
      matches,
      expectedArs: expected.ars,
      expectedUsd: expected.usd,
      countedArs: finalCounted.ars,
      countedUsd: finalCounted.usd,
      note: note || null,
      ...(matches
        ? {}
        : {
            adjustmentArs: diff.ars,
            adjustmentUsd: diff.usd,
            adjustedAt: now,
            adjustedById: user.id,
            adjustedByName: name,
            reviewedAt: now,
            reviewedById: user.id,
            reviewedByName: name,
          }),
    },
  });
  if (matches) revalidateCashCount();
  else revalidateAdjustment();
  return {};
}

/**
 * Un admin revisa un arqueo del Home con diferencia: deja de figurar como
 * alerta. Con `adjust`, además lo contado pasa a ser el saldo de la cuenta de
 * efectivo (la diferencia queda como pérdida o sobrante, v157).
 */
export async function reviewCashCount(id: string, reviewNote: string, adjust = false): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "No tenés permiso para revisar arqueos." };
  const note = reviewNote.trim().slice(0, 1000);

  const count = await prisma.cashCount.findUnique({ where: { id } });
  if (!count || count.matches || count.reviewedAt) return { error: "Ese arqueo ya estaba revisado." };

  const now = new Date();
  const name = displayName(user);
  let adjustment = {};
  if (adjust) {
    // Los del Home anteriores a v157 no guardaban la cuenta: es la de efectivo.
    const account = count.paymentMethodId
      ? { id: count.paymentMethodId, name: count.accountName }
      : await getCashPrincipal(true);
    if (!account) return { error: "No hay una cuenta de efectivo a la que aplicar el ajuste." };
    const diff = cashCountDiff(
      { ars: Number(count.expectedArs), usd: Number(count.expectedUsd) },
      { ars: Number(count.countedArs), usd: Number(count.countedUsd) },
    );
    adjustment = {
      paymentMethodId: account.id,
      accountName: account.name,
      adjustmentArs: diff.ars,
      adjustmentUsd: diff.usd,
      adjustedAt: now,
      adjustedById: user.id,
      adjustedByName: name,
    };
  }

  const { count: updated } = await prisma.cashCount.updateMany({
    where: { id, matches: false, reviewedAt: null },
    data: { reviewedAt: now, reviewedById: user.id, reviewedByName: name, reviewNote: note || null, ...adjustment },
  });
  if (updated === 0) return { error: "Ese arqueo ya estaba revisado." };
  if (adjust) revalidateAdjustment();
  else revalidateCashCount();
  return {};
}

/**
 * Anula el ajuste de un arqueo (por ejemplo, apareció la plata o el
 * movimiento que faltaba): el saldo vuelve a lo que calcula Andes y sale de
 * Reportes. Queda registrado quién y cuándo; no se puede volver a aplicar.
 */
export async function voidCashCountAdjustment(id: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "No tenés permiso para anular ajustes." };
  const { count } = await prisma.cashCount.updateMany({
    where: { id, adjustedAt: { not: null }, adjustmentVoidedAt: null },
    data: { adjustmentVoidedAt: new Date(), adjustmentVoidedById: user.id, adjustmentVoidedByName: displayName(user) },
  });
  if (count === 0) return { error: "Ese ajuste ya estaba anulado." };
  revalidateAdjustment();
  return {};
}
