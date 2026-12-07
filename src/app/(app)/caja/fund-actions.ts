"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { fundBalance, fundYield } from "@/lib/investment-funds";

const createSchema = z.object({
  paymentMethodId: z.string().min(1),
  type: z.enum(["deposit", "withdrawal"]),
  amount: z.coerce.number().positive(),
  currency: z.enum(["ars", "usd"]),
  note: z.string().trim().max(500).default(""),
});

export type FundMovementResult = { error?: string; ok?: boolean };

/**
 * Depósito/retiro de fondos de inversión de una cuenta propia — puramente
 * informativo: no genera un `CashMovement` ni cambia el saldo de Caja de la
 * cuenta (ver `PaymentMethod.hasInvestmentFunds` en el schema). Solo admin,
 * mismo criterio que Saldos.
 */
export async function createFundMovement(_prev: FundMovementResult, formData: FormData): Promise<FundMovementResult> {
  const user = await requireAdmin();
  const parsed = createSchema.safeParse({
    paymentMethodId: formData.get("paymentMethodId"),
    type: formData.get("type"),
    amount: formData.get("amount"),
    currency: formData.get("currency"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return { error: "Revisá el monto — tiene que ser mayor a cero." };
  const d = parsed.data;

  const account = await prisma.paymentMethod.findUnique({ where: { id: d.paymentMethodId } });
  if (!account || account.ownership !== "own" || !account.hasInvestmentFunds) {
    return { error: "Esta cuenta no tiene fondos de inversión habilitados." };
  }

  await prisma.fundMovement.create({
    data: {
      paymentMethodId: d.paymentMethodId,
      type: d.type,
      amount: d.amount,
      currency: d.currency,
      note: d.note || null,
      createdByName: displayName(user),
    },
  });

  revalidatePath("/caja/saldos/[id]", "page");
  return { ok: true };
}

const yieldSchema = z.object({
  paymentMethodId: z.string().min(1),
  currency: z.enum(["ars", "usd"]),
  /** Saldo real del fondo que informa el banco/broker. */
  realBalance: z.number().min(0).max(9_999_999_999),
  /** El saldo registrado que vio quien carga: si cambió mientras tanto, no se guarda. */
  seen: z.number(),
  note: z.string().trim().max(500).default(""),
});

/**
 * Rendimiento de un fondo (v159): se informa el saldo real del fondo y la
 * diferencia con lo registrado queda como `FundMovement` `yield` (con signo,
 * negativo = pérdida). A diferencia de depositar/retirar, sí cambia el saldo
 * de la cuenta y entra en el Neto de Reportes (ver `getAdjustmentEvents`).
 * No es un `CashMovement`: no dispara comisiones ni facturación automática.
 */
export async function recordFundYield(input: z.input<typeof yieldSchema>): Promise<FundMovementResult> {
  const user = await requireAdmin();
  const parsed = yieldSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisá el saldo real: tiene que ser un número, cero o más." };
  const d = parsed.data;

  const account = await prisma.paymentMethod.findUnique({ where: { id: d.paymentMethodId } });
  if (!account || account.ownership !== "own" || !account.hasInvestmentFunds) {
    return { error: "Esta cuenta no tiene fondos de inversión habilitados." };
  }
  if (account.financeOnly && !hasFinanceAccess(user.role, user.owner)) {
    return { error: "No tenés acceso a esta cuenta." };
  }

  const movements = await prisma.fundMovement.findMany({
    where: { paymentMethodId: d.paymentMethodId, deletedAt: null },
    select: { type: true, amount: true, currency: true, createdAt: true },
  });
  const recorded = fundBalance(movements.map((m) => ({ ...m, amount: Number(m.amount) })))[d.currency];
  if (Math.abs(recorded - d.seen) >= 0.005) {
    return { error: "El saldo registrado del fondo cambió mientras cargabas. Cerrá y volvé a abrir para ver el nuevo." };
  }
  const amount = fundYield(recorded, d.realBalance);
  if (amount === 0) return { error: "El saldo real es igual al registrado: no hay rendimiento para cargar." };

  await prisma.fundMovement.create({
    data: {
      paymentMethodId: d.paymentMethodId,
      type: "yield",
      amount,
      currency: d.currency,
      reportedBalance: d.realBalance,
      note: d.note || null,
      createdByName: displayName(user),
    },
  });

  revalidateYield();
  return { ok: true };
}

/** Un rendimiento cambia saldos y el Neto de Reportes (cacheado). */
function revalidateYield() {
  revalidatePath("/caja");
  revalidatePath("/caja/saldos/[id]", "page");
  revalidateTag("reports", "max");
}

/**
 * Elimina un movimiento de fondos mal cargado (soft delete, motivo
 * obligatorio) — no se edita: se elimina y se vuelve a cargar, mismo criterio
 * que `AccountTransfer`.
 */
export async function deleteFundMovement(id: string, formData: FormData) {
  const user = await requireAdmin();
  const note = z.string().trim().min(1).max(300).parse(formData.get("note"));

  const existing = await prisma.fundMovement.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) throw new Error("Movimiento no encontrado");

  await prisma.fundMovement.update({
    where: { id },
    data: { deletedAt: new Date(), deletedByName: displayName(user), deleteNote: note },
  });

  if (existing.type === "yield") revalidateYield();
  else revalidatePath("/caja/saldos/[id]", "page");
}
