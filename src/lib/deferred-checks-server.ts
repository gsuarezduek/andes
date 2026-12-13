import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { expandAccountIds } from "@/lib/cash-movement-filter";
import { formatDate } from "@/lib/datetime";
import { applyMovementDelete, assertMovementDeletable, MovementEditError } from "@/lib/cash-movement-edit";
import type { CashMovementFieldChange } from "@/lib/cash";
import type { Currency } from "@/lib/currency";
import {
  CHECK_STATUS_LABELS,
  checkStatus,
  debitDateFromKey,
  resolveDebitDate,
  type CheckStatus,
} from "@/lib/deferred-check";

/**
 * Cheques diferidos (v205): la vista «Cheques pendientes» (`/caja/cheques`),
 * sus acciones y las herramientas de los agentes. Ver `deferred-check.ts`
 * para las reglas.
 */

/** Error de una acción sobre un cheque: el mensaje es para mostrarle a quien la hizo. */
export class CheckActionError extends Error {}

export type CheckView = {
  id: string;
  checkNumber: string | null;
  description: string;
  recipientName: string | null;
  accountId: string | null;
  accountName: string;
  categoryName: string | null;
  amount: number;
  currency: Currency;
  /** Emisión (`createdAt`): la fecha del gasto en Movimientos y Reportes. */
  issueDate: Date;
  /** Cobro: la fecha en que resta del saldo de la cuenta. */
  debitDate: Date;
  status: CheckStatus;
  /** Comisión automática del medio de pago, que se debita junto con el cheque (null si no tiene). */
  commission: number | null;
  debitConfirmedAt: Date | null;
  debitConfirmedByName: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  createdByName: string | null;
};

export type CheckFilter = {
  status: CheckStatus | "all";
  /** Cuentas (principales o subcuentas); una principal incluye sus subcuentas. Vacío = todas. */
  accountIds?: string[];
  /** Rango de fecha de cobro, "YYYY-MM-DD" inclusive (hora de Mendoza). */
  from?: string;
  to?: string;
  canSeeFinanceOnly: boolean;
  order?: "asc" | "desc";
  limit?: number;
  now?: Date;
};

function nextDayKey(key: string): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

export async function getChecks(filter: CheckFilter): Promise<CheckView[]> {
  const now = filter.now ?? new Date();
  const hidden = await financeOnlyAccountIds(filter.canSeeFinanceOnly);
  const accountIds = filter.accountIds?.length
    ? expandAccountIds(filter.accountIds, await prisma.paymentMethod.findMany({ select: { id: true, parentId: true } }))
    : [];

  const statusWhere: Record<CheckStatus | "all", Prisma.CashMovementWhereInput> = {
    pending: { deletedAt: null, debitDate: { gt: now } },
    debited: { deletedAt: null, debitDate: { lte: now } },
    voided: { checkVoidedAt: { not: null } },
    all: { OR: [{ deletedAt: null }, { checkVoidedAt: { not: null } }] },
  };
  const and: Prisma.CashMovementWhereInput[] = [statusWhere[filter.status]];
  if (filter.from) and.push({ debitDate: { gte: debitDateFromKey(filter.from) } });
  if (filter.to) and.push({ debitDate: { lt: debitDateFromKey(nextDayKey(filter.to)) } });
  if (accountIds.length) and.push({ paymentMethodId: { in: accountIds } });
  // Las cuentas "Solo Finanzas" (origen o destino) no asoman para quien no las ve.
  if (hidden.length) {
    and.push({ OR: [{ paymentMethodId: null }, { paymentMethodId: { notIn: hidden } }] });
    and.push({ OR: [{ recipientPaymentMethodId: null }, { recipientPaymentMethodId: { notIn: hidden } }] });
  }

  const rows = await prisma.cashMovement.findMany({
    where: { isCheck: true, type: "expense", debitDate: { not: null }, AND: and },
    orderBy: [{ debitDate: filter.order ?? "asc" }, { createdAt: "asc" }],
    ...(filter.limit ? { take: filter.limit } : {}),
  });
  const commissions = rows.length
    ? await prisma.cashMovement.findMany({
        where: { commissionSourceId: { in: rows.map((r) => r.id) }, deletedAt: null },
        select: { commissionSourceId: true, amount: true },
      })
    : [];
  const commissionBySource = new Map(commissions.map((c) => [c.commissionSourceId!, Number(c.amount)]));

  return rows.map((r) => ({
    id: r.id,
    checkNumber: r.checkNumber,
    description: r.description,
    recipientName: r.recipientPaymentMethodName,
    accountId: r.paymentMethodId,
    accountName: r.paymentMethodName,
    categoryName: r.categoryName,
    amount: Number(r.amount),
    currency: r.currency,
    issueDate: r.createdAt,
    debitDate: r.debitDate!,
    status: checkStatus(r, now),
    commission: commissionBySource.get(r.id) ?? null,
    debitConfirmedAt: r.debitConfirmedAt,
    debitConfirmedByName: r.debitConfirmedByName,
    voidedAt: r.checkVoidedAt,
    voidReason: r.checkVoidReason,
    createdByName: r.createdByName,
  }));
}

type Editor = { id: string; name: string; apiTokenId?: string | null };

async function findCheck(tx: Prisma.TransactionClient, id: string, canSeeFinanceOnly: boolean) {
  const check = await tx.cashMovement.findUnique({ where: { id } });
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  if (
    !check ||
    !check.isCheck ||
    !check.debitDate ||
    [check.paymentMethodId, check.recipientPaymentMethodId].some((a) => a != null && hidden.includes(a))
  ) {
    throw new CheckActionError("No hay ningún cheque con ese id.");
  }
  if (check.deletedAt) {
    throw new CheckActionError(check.checkVoidedAt ? "Ese cheque está anulado." : "Ese cheque está eliminado.");
  }
  return check as typeof check & { debitDate: Date };
}

/**
 * Cambia la fecha de cobro de un cheque (si el banco lo debitó otro día) o,
 * con `confirm`, lo marca como debitado en la fecha real (hoy o antes). Queda
 * en el historial del movimiento con el motivo, y la comisión automática del
 * cheque se mueve con él. El saldo de la cuenta, su evolución y los arqueos
 * futuros lo toman solos (se calculan con la fecha de cobro). Devuelve los
 * cambios (vacío = ya estaba así).
 */
export async function changeCheckDebitDate(
  input: { id: string; dateKey: string; reason?: string; confirm?: boolean; canSeeFinanceOnly: boolean },
  editor: Editor,
  now: Date = new Date(),
): Promise<CashMovementFieldChange[]> {
  return prisma.$transaction(async (tx) => {
    const check = await findCheck(tx, input.id, input.canSeeFinanceOnly);
    const resolved = resolveDebitDate(input.dateKey, check.createdAt, { realDebit: input.confirm, now });
    if (!resolved.ok) throw new CheckActionError(resolved.error);
    const nextDate = resolved.debitDate;

    const changes: CashMovementFieldChange[] = [];
    const data: Prisma.CashMovementUncheckedUpdateInput = {};
    if (nextDate.getTime() !== check.debitDate.getTime()) {
      changes.push({ field: "Fecha de cobro", from: formatDate(check.debitDate), to: formatDate(nextDate) });
      data.debitDate = nextDate;
    }
    if (input.confirm && !check.debitConfirmedAt) {
      changes.push({
        field: "Estado",
        from: CHECK_STATUS_LABELS[checkStatus(check, now)],
        to: "Debitado (confirmado)",
      });
      data.debitConfirmedAt = now;
      data.debitConfirmedByName = editor.name;
    }
    if (changes.length === 0) return changes;

    const reason = input.reason?.trim();
    const log = (cashMovementId: string, rows: CashMovementFieldChange[]) =>
      tx.cashMovementEdit.create({
        data: {
          cashMovementId,
          action: "updated",
          changes: reason ? [...rows, { field: "Motivo", from: "—", to: reason }] : rows,
          editedById: editor.id,
          editedByName: editor.name,
          apiTokenId: editor.apiTokenId ?? null,
        },
      });
    await tx.cashMovement.update({ where: { id: check.id }, data });
    await log(check.id, changes);

    // La comisión del cheque se debita con él (ver `applyCommission`).
    if (data.debitDate) {
      const commission = await tx.cashMovement.findFirst({ where: { commissionSourceId: check.id, deletedAt: null } });
      if (commission && commission.debitDate?.getTime() !== nextDate.getTime()) {
        await tx.cashMovement.update({ where: { id: commission.id }, data: { debitDate: nextDate, createdAt: nextDate } });
        await log(commission.id, [
          {
            field: "Fecha de cobro",
            from: commission.debitDate ? formatDate(commission.debitDate) : formatDate(commission.createdAt),
            to: formatDate(nextDate),
          },
        ]);
      }
    }
    return changes;
  });
}

/**
 * Anula un cheque (se rompió o se reemplazó): el egreso queda eliminado, con
 * su comisión, y el motivo en el historial. Ya no cuenta en el saldo, en
 * Movimientos ni en Reportes; se sigue viendo en «Anulados».
 */
export async function voidCheck(
  input: { id: string; reason: string; canSeeFinanceOnly: boolean },
  editor: Editor,
  now: Date = new Date(),
): Promise<void> {
  const reason = input.reason.trim();
  if (!reason) throw new CheckActionError("Contá por qué se anula el cheque.");
  await prisma.$transaction(async (tx) => {
    const check = await findCheck(tx, input.id, input.canSeeFinanceOnly);
    try {
      assertMovementDeletable(check);
    } catch (e) {
      if (e instanceof MovementEditError) throw new CheckActionError(e.message);
      throw e;
    }
    await tx.cashMovement.update({ where: { id: check.id }, data: { checkVoidedAt: now, checkVoidReason: reason } });
    await applyMovementDelete(tx, check, `Cheque anulado: ${reason}`, { id: editor.id, name: editor.name });
  });
}
