import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { syncExpenseCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import type { CostAccountOption, MaintenanceCostOptions } from "@/lib/maintenance-cost";

type Tx = Prisma.TransactionClient;
type Actor = { id: string; name: string };

/**
 * El costo de un mantenimiento (service/arreglo/gasto) se carga de una de dos
 * formas (v189):
 *
 * - **"Queda a deber"** (`debt`, lo de siempre desde v95): el taller/proveedor
 *   lo acumula como **deuda** en su cuenta corriente de Caja y el pago real se
 *   anota después ("+ Pago" en la cuenta del proveedor), compensando esa
 *   deuda. La cuenta tiene que ser de un proveedor o asociado.
 * - **"Ya se pagó"** (`paid`): se pagó en el momento desde una cuenta propia
 *   (Origen, ej. Efectivo) a una cuenta ajena (Destino opcional: proveedor,
 *   asociado o una de gastos varios como «Otros»). Es un egreso de Caja, igual
 *   que «+ Egreso». Si el Destino es un proveedor/asociado, además se le anota
 *   la deuda: así su cuenta corriente queda en cero (deuda + pago) en vez de
 *   quedar a favor nuestro.
 *
 * `none` (casilla "No cargar deuda"): el costo queda solo en el mantenimiento,
 * para cuando la deuda se registra aparte con una compensación.
 */
export type MaintenanceCostForm =
  | { mode: "none" }
  | { mode: "debt"; accountId?: string; accountNote?: string }
  | {
      mode: "paid";
      originId?: string;
      originNote?: string;
      recipientId?: string;
      recipientNote?: string;
      categoryId?: string;
    };

function field(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, 300) : undefined;
}

/** Lee los campos de `MaintenanceCostField` (ver `costMode`). */
export function readMaintenanceCostForm(formData: FormData): MaintenanceCostForm {
  if (formData.get("costMode") === "paid") {
    return {
      mode: "paid",
      originId: field(formData, "costOriginId"),
      originNote: field(formData, "costOriginNote"),
      recipientId: field(formData, "costRecipientId"),
      recipientNote: field(formData, "costRecipientNote"),
      categoryId: field(formData, "costCategoryId"),
    };
  }
  if (formData.get("skipDebt") === "on") return { mode: "none" };
  return { mode: "debt", accountId: field(formData, "accountId"), accountNote: field(formData, "accountNote") };
}

export type PreparedMaintenanceCost = {
  debt: Prisma.CashMovementUncheckedCreateInput | null;
  expense: Prisma.CashMovementUncheckedCreateInput | null;
};

/**
 * Valida las cuentas elegidas y arma los `CashMovement` a crear (deuda y/o
 * egreso) — se escriben con `writeMaintenanceCost` dentro de la transacción
 * del caller. `null` si no hay nada que cargar en Caja.
 */
export async function prepareMaintenanceCost({
  form,
  amount,
  description,
  user,
  canSeeFinanceOnly,
}: {
  form: MaintenanceCostForm;
  amount: number;
  description: string;
  user: Actor;
  canSeeFinanceOnly: boolean;
}): Promise<PreparedMaintenanceCost | null> {
  if (!(amount > 0) || form.mode === "none") return null;
  const audit = { createdById: user.id, createdByName: user.name };

  if (form.mode === "debt") {
    if (!form.accountId) throw new Error("Indicá a qué proveedor se le debe este gasto.");
    const account = await prisma.paymentMethod.findUnique({
      where: { id: form.accountId },
      select: { id: true, name: true, ownership: true, requiresNote: true },
    });
    if (!account || (account.ownership !== "provider" && account.ownership !== "associate")) {
      throw new Error("La cuenta elegida no es un proveedor/asociado.");
    }
    if (account.requiresNote && !form.accountNote) throw new Error("Esta cuenta requiere indicar a dónde fue.");
    return {
      debt: {
        type: "debt",
        description,
        amount,
        paymentMethodName: "",
        recipientPaymentMethodId: account.id,
        recipientPaymentMethodName: account.name,
        recipientPaymentMethodNote: account.requiresNote ? (form.accountNote ?? null) : null,
        ...audit,
      },
      expense: null,
    };
  }

  // "Ya se pagó": egreso de una cuenta propia, con las mismas reglas que
  // «+ Egreso» de Caja (`createMovement`).
  if (!form.originId) throw new Error("Indicá de qué cuenta salió la plata.");
  const origin = await prisma.paymentMethod.findUnique({
    where: { id: form.originId },
    select: { id: true, name: true, ownership: true, requiresNote: true, active: true, isBitcoin: true },
  });
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  if (!origin || !origin.active || origin.ownership !== "own" || origin.isBitcoin || hidden.includes(origin.id)) {
    throw new Error("La cuenta de origen no es una cuenta propia disponible.");
  }
  if (origin.requiresNote && !form.originNote) throw new Error("La cuenta de origen requiere indicar a dónde fue.");

  let recipient: { id: string; name: string; ownership: string; requiresNote: boolean } | null = null;
  if (form.recipientId) {
    const found = await prisma.paymentMethod.findUnique({
      where: { id: form.recipientId },
      select: { id: true, name: true, ownership: true, requiresNote: true, active: true },
    });
    if (!found || !found.active || found.ownership === "own") {
      throw new Error("El destino tiene que ser una cuenta ajena (proveedor, asociado u otros).");
    }
    if (found.requiresNote && !form.recipientNote) throw new Error("El destino requiere indicar a dónde fue.");
    recipient = found;
  }

  let category: { id: string; name: string } | null = null;
  if (form.categoryId) {
    category = await prisma.cashMovementCategory.findFirst({
      where: { id: form.categoryId, active: true },
      select: { id: true, name: true },
    });
    if (!category) throw new Error("Categoría inválida.");
  }

  const recipientFields = recipient
    ? {
        recipientPaymentMethodId: recipient.id,
        recipientPaymentMethodName: recipient.name,
        recipientPaymentMethodNote: recipient.requiresNote ? (form.recipientNote ?? null) : null,
      }
    : {};
  const hasCurrentAccount = recipient?.ownership === "provider" || recipient?.ownership === "associate";

  return {
    debt: hasCurrentAccount
      ? { type: "debt", description, amount, paymentMethodName: "", ...recipientFields, ...audit }
      : null,
    expense: {
      type: "expense",
      description,
      amount,
      paymentMethodId: origin.id,
      paymentMethodName: origin.name,
      paymentMethodNote: origin.requiresNote ? (form.originNote ?? null) : null,
      ...recipientFields,
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
      ...audit,
    },
  };
}

/** Crea la deuda y/o el egreso preparados, con la comisión del medio de pago. */
export async function writeMaintenanceCost(tx: Tx, prepared: PreparedMaintenanceCost | null, user: Actor): Promise<void> {
  if (!prepared) return;
  if (prepared.debt) await tx.cashMovement.create({ data: prepared.debt });
  if (prepared.expense) {
    const expense = await tx.cashMovement.create({ data: prepared.expense });
    // Mismo alta que «+ Egreso» de Caja (ver `createMovement`).
    await syncExpenseCommission(tx, expense.id, user);
    await syncAutoInvoice(tx, expense.id);
  }
}

/**
 * Cuentas y categorías que ofrece `MaintenanceCostField`: proveedores y
 * asociados (deuda o destino), cuentas propias (origen, sin las "Solo
 * Finanzas" que quien mira no ve ni las Bitcoin) y gastos varios (destino).
 */
export async function getMaintenanceCostOptions(canSeeFinanceOnly: boolean): Promise<MaintenanceCostOptions> {
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  const [rows, categories] = await Promise.all([
    prisma.paymentMethod.findMany({
      where: { active: true, isBitcoin: false, ...(hidden.length ? { id: { notIn: hidden } } : {}) },
      orderBy: { ordering: "asc" },
      select: { id: true, name: true, requiresNote: true, ownership: true, parentId: true },
    }),
    prisma.cashMovementCategory.findMany({
      where: { active: true },
      orderBy: { ordering: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const accounts: CostAccountOption[] = rows;
  return { accounts, categories };
}
