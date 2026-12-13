"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { CheckActionError, changeCheckDebitDate, voidCheck } from "@/lib/deferred-checks-server";
import { MovementCreateError, createCheckInstallments } from "@/lib/cash-movement-create";

/**
 * Cheques diferidos (v205). Cargar varios cheques de una vez, como cualquier
 * egreso, lo puede hacer cualquier rol; cambiar la fecha de cobro, marcarlo
 * debitado o anularlo, admin y superiores (la vista «Cheques pendientes» ya
 * es solo admin). Devuelven `{ error }` en vez de tirar: en producción Next
 * oculta el mensaje de un error.
 */

export type CheckActionResult = { error?: string; changed?: boolean };

function revalidateChecks() {
  revalidatePath("/caja");
  revalidatePath("/caja/cheques");
  revalidatePath("/caja/saldos/[id]", "page");
  // La comisión de un cheque va en su fecha de cobro: mover la fecha la cambia de mes en Reportes.
  revalidateTag("reports", "max");
}

async function run(fn: () => Promise<boolean | void>): Promise<CheckActionResult> {
  try {
    const changed = await fn();
    revalidateChecks();
    return { changed: changed !== false };
  } catch (e) {
    if (e instanceof CheckActionError || e instanceof MovementCreateError) return { error: e.message };
    throw e;
  }
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida.");

export async function changeCheckDebitDateAction(id: string, dateKey: string, reason: string): Promise<CheckActionResult> {
  const user = await requireAdmin();
  const date = dateSchema.safeParse(dateKey);
  if (!date.success) return { error: "La fecha no es válida." };
  return run(async () => {
    const changes = await changeCheckDebitDate(
      { id, dateKey: date.data, reason, canSeeFinanceOnly: hasFinanceAccess(user.role, user.owner) },
      { id: user.id, name: displayName(user) },
    );
    return changes.length > 0;
  });
}

export async function markCheckDebitedAction(id: string, dateKey: string, note: string): Promise<CheckActionResult> {
  const user = await requireAdmin();
  const date = dateSchema.safeParse(dateKey);
  if (!date.success) return { error: "La fecha no es válida." };
  return run(async () => {
    const changes = await changeCheckDebitDate(
      { id, dateKey: date.data, reason: note, confirm: true, canSeeFinanceOnly: hasFinanceAccess(user.role, user.owner) },
      { id: user.id, name: displayName(user) },
    );
    return changes.length > 0;
  });
}

export async function voidCheckAction(id: string, reason: string): Promise<CheckActionResult> {
  const user = await requireAdmin();
  return run(() =>
    voidCheck(
      { id, reason, canSeeFinanceOnly: hasFinanceAccess(user.role, user.owner) },
      { id: user.id, name: displayName(user) },
    ),
  );
}

const installmentsSchema = z.object({
  description: z.string().trim().min(1).max(480),
  currency: z.enum(["ars", "usd"]).default("ars"),
  paymentMethodId: z.string().min(1),
  paymentMethodNote: z.string().trim().max(300).optional(),
  recipientPaymentMethodId: z.string().optional(),
  recipientPaymentMethodNote: z.string().trim().max(300).optional(),
  categoryId: z.string().optional(),
  date: z.string().optional(),
  skipCommission: z.boolean(),
  checks: z
    .array(
      z.object({
        number: z.string().trim().max(50).optional(),
        amount: z.coerce.number(),
        debitDateKey: z.string(),
      }),
    )
    .max(36),
});

export type CheckInstallmentsResult = { error?: string; count?: number };

/** «Varios cheques» (cuotas) desde «+ Egreso»: todos o ninguno. */
export async function createCheckInstallmentsAction(formData: FormData): Promise<CheckInstallmentsResult> {
  const user = await requireUser();
  let checks: unknown;
  try {
    checks = JSON.parse(formData.get("checks")?.toString() ?? "[]");
  } catch {
    return { error: "Revisá los cheques cargados." };
  }
  const parsed = installmentsSchema.safeParse({
    description: formData.get("description"),
    currency: formData.get("currency") || undefined,
    paymentMethodId: formData.get("paymentMethodId"),
    paymentMethodNote: formData.get("paymentMethodNote") || undefined,
    recipientPaymentMethodId: formData.get("recipientPaymentMethodId") || undefined,
    recipientPaymentMethodNote: formData.get("recipientPaymentMethodNote") || undefined,
    categoryId: formData.get("categoryId") || undefined,
    date: formData.get("date")?.toString() || undefined,
    skipCommission: formData.get("skipCommission") === "on",
    checks,
  });
  if (!parsed.success) return { error: "Revisá el detalle, la cuenta y los cheques." };
  const { date, checks: rows, ...base } = parsed.data;
  try {
    const ids = await createCheckInstallments({ ...base, dateKey: date }, rows, { id: user.id, name: displayName(user) });
    return { count: ids.length };
  } catch (e) {
    if (e instanceof MovementCreateError) return { error: e.message };
    throw e;
  }
}
