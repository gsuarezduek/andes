"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { fundBalance, fundYield } from "@/lib/investment-funds";
import { FundYieldError, createFundYield, deleteFundMovementRecord, getYieldAccount } from "@/lib/fund-yield";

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
 * El alta es la misma que usan los agentes (`createFundYield`, v190).
 */
export async function recordFundYield(input: z.input<typeof yieldSchema>): Promise<FundMovementResult> {
  const user = await requireAdmin();
  const parsed = yieldSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisá el saldo real: tiene que ser un número, cero o más." };
  const d = parsed.data;

  try {
    await getYieldAccount(d.paymentMethodId, { canSeeFinanceOnly: hasFinanceAccess(user.role, user.owner) });
  } catch (e) {
    if (e instanceof FundYieldError) return { error: e.message };
    throw e;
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

  await createFundYield(
    {
      paymentMethodId: d.paymentMethodId,
      amount,
      currency: d.currency,
      reportedBalance: d.realBalance,
      note: d.note,
    },
    { name: displayName(user) },
  );
  return { ok: true };
}

const balanceYieldSchema = z.object({
  paymentMethodId: z.string().min(1),
  /** Con signo: negativo = pérdida. Nunca cero. */
  amount: z.number().min(-1_000_000_000).max(1_000_000_000),
  currency: z.enum(["ars", "usd"]),
  /** "YYYY-MM-DD" en hora de Mendoza; vacío = hoy. */
  dateKey: z.string().trim().max(10).default(""),
  note: z.string().trim().max(500).default(""),
});

/**
 * «Cargar rendimiento» de una cuenta que rinde sobre el saldo
 * (`PaymentMethod.yieldsOnBalance`, v191: ej. Mercado Pago). Se carga el monto
 * directo (con signo) — no hay saldo de fondo contra el cual calcularlo. Es el
 * mismo `FundMovement` `yield` que «Cargar saldo real» y que los agentes
 * (`createFundYield`): suma al saldo y al Neto de Reportes como rendimiento,
 * nunca es ingreso, ni comisión, ni facturación.
 */
export async function recordBalanceYield(input: z.input<typeof balanceYieldSchema>): Promise<FundMovementResult> {
  const user = await requireAdmin();
  const parsed = balanceYieldSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisá el monto." };
  const d = parsed.data;

  try {
    await getYieldAccount(d.paymentMethodId, { canSeeFinanceOnly: hasFinanceAccess(user.role, user.owner) });
    await createFundYield(
      { paymentMethodId: d.paymentMethodId, amount: d.amount, currency: d.currency, note: d.note, dateKey: d.dateKey },
      { name: displayName(user) },
    );
  } catch (e) {
    if (e instanceof FundYieldError) return { error: e.message };
    throw e;
  }
  return { ok: true };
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

  await deleteFundMovementRecord(id, note, displayName(user));
}
