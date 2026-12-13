import "server-only";
import type { CashMovement, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { CashMovementFieldChange } from "@/lib/cash";
import { diffDescriptionAndAmount } from "@/lib/movement-audit";
import { currencyLabels } from "@/lib/currency";
import { computeBalance, formatMoney, paidTotal, roundMoney, type ContractPricing } from "@/lib/contract";
import { guaranteeSideOf, rebalanceGuarantee, type CounterpartAction } from "@/lib/guarantee-rebalance";
import {
  syncCommission,
  syncExpenseCommission,
  deleteCommissionOf,
  removeSkippedExpenseCommission,
} from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { invoicedChangeError } from "@/lib/invoicing-rules";
import { BITCOIN_ACCOUNT_ERROR } from "@/lib/account-transfers";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { autoUnverifyRoomBooking } from "@/lib/room-booking-verification-server";
import type { MovementEditInput, MovementEditSnapshot } from "@/lib/cash-change-request";
import { formatDateTime } from "@/lib/datetime";

/**
 * Edición y borrado de un ingreso/egreso de Caja, compartidos entre el camino
 * directo (un admin) y la aprobación de un pedido de un empleado
 * (`CashMovementChangeRequest`). Un error de validación es un
 * `MovementEditError`: su mensaje es para mostrarle al usuario.
 */
export class MovementEditError extends Error {}

type Tx = Prisma.TransactionClient;
type Actor = { id: string | null; name: string };

export function movementSnapshot(m: CashMovement): MovementEditSnapshot {
  return {
    description: m.description,
    amount: Number(m.amount),
    currency: m.currency,
    paymentMethodId: m.paymentMethodId,
    paymentMethodNote: m.paymentMethodNote,
    recipientPaymentMethodId: m.recipientPaymentMethodId,
    recipientPaymentMethodNote: m.recipientPaymentMethodNote,
    categoryId: m.categoryId,
  };
}

/**
 * Corrección del importe de un movimiento que salió de resolver una garantía
 * (la devolución o lo que la empresa se quedó): el otro lado se ajusta para
 * que la suma siga siendo lo tomado (ver `rebalanceGuarantee`).
 */
type GuaranteeAdjustment = {
  source: CashMovement;
  /** Cómo está repartida hoy, según los movimientos (no el resumen guardado, que pudo quedar viejo). */
  before: { returned: number; kept: number };
  returned: number;
  kept: number;
  counterpart: CashMovement | null;
  counterpartAction: CounterpartAction;
  counterpartSide: "returned" | "kept";
};

export type ResolvedMovementEdit = {
  data: Prisma.CashMovementUncheckedUpdateInput;
  changes: CashMovementFieldChange[];
  commissionInputsChanged: boolean;
  accountChanged: boolean;
  guarantee: GuaranteeAdjustment | null;
};

function guaranteeSummary(returned: number, kept: number, currency: CashMovement["currency"]) {
  return `Devuelto ${formatMoney(returned, currency)} · Cobrado ${formatMoney(kept, currency)}`;
}

/** Ver `GuaranteeAdjustment`. Null si el movimiento no es de una garantía o no cambió el importe. */
async function resolveGuaranteeAdjustment(
  existing: CashMovement,
  amount: number,
  currency: CashMovement["currency"],
): Promise<GuaranteeAdjustment | null> {
  const amountChanged = Number(existing.amount) !== amount;
  const currencyChanged = existing.currency !== currency;

  // La toma de una garantía ya resuelta: su importe está repartido en lo
  // devuelto/cobrado, que es lo que se corrige.
  if (existing.isGuarantee && existing.type === "income" && existing.guaranteeResolvedAt) {
    if (amountChanged || currencyChanged) {
      throw new MovementEditError(
        "Esta garantía ya se resolvió: corregí el importe devuelto o cobrado en su historial (Caja → Garantías).",
      );
    }
    return null;
  }

  if (!existing.guaranteeSourceId || (!amountChanged && !currencyChanged)) return null;
  if (currencyChanged) throw new MovementEditError("La moneda tiene que ser la de la garantía.");

  const [source, siblings] = await Promise.all([
    prisma.cashMovement.findUnique({ where: { id: existing.guaranteeSourceId } }),
    prisma.cashMovement.findMany({
      where: { guaranteeSourceId: existing.guaranteeSourceId, deletedAt: null, id: { not: existing.id } },
    }),
  ]);
  if (!source || source.deletedAt) return null;

  const side = guaranteeSideOf(existing);
  const sameSide = siblings.filter((m) => guaranteeSideOf(m) === side);
  const otherSide = siblings.filter((m) => guaranteeSideOf(m) !== side);
  if (otherSide.length > 1) {
    throw new MovementEditError("Esta garantía tiene varios movimientos: corregilos uno por uno sin cambiar el importe.");
  }
  const counterpart = otherSide[0] ?? null;
  const sum = (list: CashMovement[]) => list.reduce((s, m) => s + Number(m.amount), 0);
  const sameSideNow = roundMoney(sum(sameSide) + Number(existing.amount));
  const otherSideNow = roundMoney(sum(otherSide));

  const plan = rebalanceGuarantee({
    total: Number(source.amount),
    side,
    newAmount: amount,
    sameSideOthers: sum(sameSide),
    counterpartAmount: counterpart ? Number(counterpart.amount) : null,
  });
  if (!plan.ok) throw new MovementEditError(plan.error);

  return {
    source,
    before:
      side === "returned"
        ? { returned: sameSideNow, kept: otherSideNow }
        : { returned: otherSideNow, kept: sameSideNow },
    returned: plan.returned,
    kept: plan.kept,
    counterpart,
    counterpartAction: plan.counterpart,
    counterpartSide: side === "returned" ? "kept" : "returned",
  };
}

/** Valida lo pedido contra el movimiento y calcula qué cambia (sin escribir nada). */
export async function resolveMovementEdit(existing: CashMovement, input: MovementEditInput): Promise<ResolvedMovementEdit> {
  const { description, amount, currency, paymentMethodId, paymentMethodNote } = input;

  const invoicedError = invoicedChangeError(existing.invoicedAt != null, {
    account: existing.paymentMethodId !== paymentMethodId,
    amount: Number(existing.amount) !== amount,
    currency: existing.currency !== currency,
  });
  if (invoicedError) throw new MovementEditError(invoicedError);

  const method = await prisma.paymentMethod.findUnique({ where: { id: paymentMethodId } });
  if (!method) throw new MovementEditError("Medio de pago inválido.");
  if (method.isBitcoin) throw new MovementEditError(BITCOIN_ACCOUNT_ERROR);
  if (method.requiresNote && !paymentMethodNote) {
    throw new MovementEditError("Este medio de pago requiere indicar a dónde fue.");
  }
  const nextNote = method.requiresNote ? (paymentMethodNote ?? null) : null;

  let recipient: { id: string; name: string; requiresNote: boolean } | null = null;
  if (existing.type === "expense" && input.recipientPaymentMethodId) {
    const found = await prisma.paymentMethod.findUnique({ where: { id: input.recipientPaymentMethodId } });
    if (!found) throw new MovementEditError("Destino inválido.");
    if (found.ownership === "own") throw new MovementEditError("El destino de un egreso tiene que ser una cuenta ajena.");
    if (found.requiresNote && !input.recipientPaymentMethodNote) {
      throw new MovementEditError("Este destino requiere indicar a dónde fue.");
    }
    recipient = found;
  }
  const nextRecipientNote = recipient?.requiresNote ? (input.recipientPaymentMethodNote ?? null) : null;

  // La categoría solo aplica a un Egreso — en un Ingreso siempre queda null.
  let category: { id: string; name: string } | null = null;
  if (existing.type === "expense" && input.categoryId) {
    category = await prisma.cashMovementCategory.findUnique({
      where: { id: input.categoryId },
      select: { id: true, name: true },
    });
    if (!category) throw new MovementEditError("Categoría inválida.");
  }

  const changes: CashMovementFieldChange[] = diffDescriptionAndAmount(existing, { description, amount }, "Detalle");
  if (existing.currency !== currency) {
    changes.push({ field: "Moneda", from: currencyLabels[existing.currency], to: currencyLabels[currency] });
  }
  const guarantee = await resolveGuaranteeAdjustment(existing, amount, currency);
  if (guarantee) {
    const { source } = guarantee;
    changes.push({
      field: "Garantía",
      from: guaranteeSummary(guarantee.before.returned, guarantee.before.kept, source.currency),
      to: guaranteeSummary(guarantee.returned, guarantee.kept, source.currency),
    });
  }
  if (existing.paymentMethodName !== method.name) {
    const field = existing.type === "expense" ? "Origen" : "Medio de pago";
    changes.push({ field, from: existing.paymentMethodName, to: method.name });
  }
  if ((existing.paymentMethodNote ?? "") !== (nextNote ?? "")) {
    changes.push({ field: "Aclaración", from: existing.paymentMethodNote ?? "—", to: nextNote ?? "—" });
  }
  if ((existing.recipientPaymentMethodName ?? "") !== (recipient?.name ?? "")) {
    changes.push({ field: "Destino", from: existing.recipientPaymentMethodName ?? "—", to: recipient?.name ?? "—" });
  }
  if ((existing.recipientPaymentMethodNote ?? "") !== (nextRecipientNote ?? "")) {
    changes.push({
      field: "Aclaración del destino",
      from: existing.recipientPaymentMethodNote ?? "—",
      to: nextRecipientNote ?? "—",
    });
  }
  if ((existing.categoryName ?? "") !== (category?.name ?? "")) {
    changes.push({ field: "Categoría", from: existing.categoryName ?? "—", to: category?.name ?? "—" });
  }

  return {
    data: {
      description,
      amount,
      currency,
      paymentMethodId: method.id,
      paymentMethodName: method.name,
      paymentMethodNote: nextNote,
      recipientPaymentMethodId: recipient?.id ?? null,
      recipientPaymentMethodName: recipient?.name ?? null,
      recipientPaymentMethodNote: nextRecipientNote,
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
    },
    changes,
    // Solo si cambió lo que la comisión depende (monto, moneda o cuenta) se
    // recalcula: editar el detalle de un movimiento viejo no debe generarle
    // una comisión retroactiva.
    commissionInputsChanged:
      Number(existing.amount) !== amount || existing.currency !== currency || existing.paymentMethodId !== method.id,
    accountChanged: existing.paymentMethodId !== method.id,
    guarantee,
  };
}

/**
 * Escribe una edición ya resuelta. `editor` es quien la hizo (o la pidió);
 * `approver`, si vino de un pedido, quien la aprobó — es también quien queda
 * como autor de los cambios derivados (comisión).
 */
export async function applyMovementEdit(
  tx: Tx,
  existing: CashMovement,
  resolved: ResolvedMovementEdit,
  editor: Actor,
  approver?: Actor,
) {
  const actor = approver ?? editor;
  await tx.cashMovement.update({ where: { id: existing.id }, data: resolved.data });
  await tx.cashMovementEdit.create({
    data: {
      cashMovementId: existing.id,
      action: "updated",
      changes: resolved.changes,
      editedById: editor.id,
      editedByName: editor.name,
      approvedByName: approver?.name ?? null,
    },
  });
  // Lo que sale de resolver una garantía no lleva comisión (decisión del
  // dueño, ver caja-cuentas.md). Editar recalcula o elimina la comisión que
  // ya tenía, pero nunca crea una nueva (v190): un rendimiento cargado como
  // ingreso al que se le borró la comisión a mano la volvía a generar al
  // corregirle el monto.
  if (resolved.commissionInputsChanged && actor.id && !existing.guaranteeSourceId) {
    const commissionActor = { id: actor.id, name: actor.name };
    const onlyExisting = { createIfMissing: false };
    if (existing.type === "income") await syncCommission(tx, existing.id, commissionActor, onlyExisting);
    else if (existing.type === "expense") await syncExpenseCommission(tx, existing.id, commissionActor, onlyExisting);
  }
  // Un egreso que pasa a una categoría de comisiones pierde su comisión
  // automática, aunque no haya cambiado nada más (v195).
  if (existing.type === "expense" && (resolved.data.categoryId ?? null) !== (existing.categoryId ?? null)) {
    await removeSkippedExpenseCommission(tx, existing.id, { id: actor.id, name: actor.name });
  }
  // Solo si cambió la cuenta: entra o sale de Facturación según la nueva.
  if (resolved.accountChanged) await syncAutoInvoice(tx, existing.id);
  if (resolved.guarantee) await applyGuaranteeAdjustment(tx, resolved.guarantee, editor, approver);
  if (existing.rentalId) await autoUnverifyRental(tx, existing.rentalId, "Se editó un movimiento de Caja de la reserva.");
  if (existing.roomBookingId) {
    await autoUnverifyRoomBooking(tx, existing.roomBookingId, "Se editó un movimiento de Caja de la reserva.");
  }
}

/**
 * Ajusta el otro lado de la garantía y el resumen guardado en la toma
 * (`guaranteeReturnedAmount`/`guaranteeChargedAmount`), igual que si se
 * hubiera resuelto con el importe corregido. Sin comisión ni facturación
 * automática: no aplican a garantías (igual que en `applyGuaranteeResolution`).
 */
async function applyGuaranteeAdjustment(tx: Tx, g: GuaranteeAdjustment, editor: Actor, approver?: Actor) {
  const actor = approver ?? editor;
  const { source, counterpart, counterpartAction } = g;
  const note = `Se corrigió la garantía: ${guaranteeSummary(g.returned, g.kept, source.currency)}`;

  await tx.cashMovement.update({
    where: { id: source.id },
    data: { guaranteeReturnedAmount: g.returned, guaranteeChargedAmount: g.kept },
  });

  if (counterpartAction.action === "create") {
    const isReturn = g.counterpartSide === "returned";
    await tx.cashMovement.create({
      data: {
        type: isReturn ? "expense" : "income",
        description: isReturn
          ? `Devolución de garantía (parcial) — ${source.description}`
          : `Diferencia no devuelta de garantía — ${source.description}`,
        amount: counterpartAction.amount,
        currency: source.currency,
        // Misma cuenta donde se tomó la garantía (una devolución creada acá se
        // puede corregir después si salió de otra).
        paymentMethodId: source.paymentMethodId,
        paymentMethodName: source.paymentMethodName,
        rentalId: source.rentalId,
        isGuarantee: isReturn,
        guaranteeSourceId: source.id,
        createdById: actor.id,
        createdByName: actor.name,
      },
    });
  } else if (counterpartAction.action === "update" && counterpart) {
    await tx.cashMovement.update({ where: { id: counterpart.id }, data: { amount: counterpartAction.amount } });
    await tx.cashMovementEdit.create({
      data: {
        cashMovementId: counterpart.id,
        action: "updated",
        changes: [
          {
            field: "Monto",
            from: formatMoney(Number(counterpart.amount), counterpart.currency),
            to: formatMoney(counterpartAction.amount, counterpart.currency),
          },
          { field: "Motivo", from: "—", to: note },
        ],
        editedById: editor.id,
        editedByName: editor.name,
        approvedByName: approver?.name ?? null,
      },
    });
  } else if (counterpartAction.action === "delete" && counterpart) {
    await applyMovementDelete(tx, counterpart, note, editor, approver);
  }
}

/** Valida que el movimiento se pueda eliminar (la UI ya lo bloquea; esta es la guarda de servidor). */
export function assertMovementDeletable(existing: CashMovement) {
  const invoicedError = invoicedChangeError(existing.invoicedAt != null, { delete: true });
  if (invoicedError) throw new MovementEditError(invoicedError);
  if (existing.isGuarantee && existing.type === "income" && existing.guaranteeResolvedAt) {
    throw new MovementEditError("Esta garantía ya se devolvió o se cobró: no se puede eliminar.");
  }
}

/**
 * Si el movimiento eliminado era una línea de pago del contrato de la reserva
 * (`RentalPayment.cashMovementId`), la saca también de ahí y recalcula
 * Paga/Saldo — si no, el cobro anulado seguía descontando del saldo. Es la
 * única forma de anular un pago ya registrado en Caja: el wizard de la
 * entrega no deja quitarlos (ver `mergeLinkedPayments`).
 */
async function removeRentalPaymentLine(tx: Tx, rentalId: string, cashMovementId: string) {
  const rental = await tx.rental.findUnique({ where: { id: rentalId }, select: { pricing: true } });
  const pricing = (rental?.pricing ?? {}) as ContractPricing;
  if (!pricing.payments?.some((p) => p.cashMovementId === cashMovementId)) return;
  const nextPayments = pricing.payments.filter((p) => p.cashMovementId !== cashMovementId);
  const nextPaid = paidTotal(nextPayments);
  const nextPricing: ContractPricing = { ...pricing, payments: nextPayments, paid: nextPaid };
  if (pricing.total != null) {
    nextPricing.balance = computeBalance({ total: pricing.total, sena: pricing.sena, paid: nextPaid }) ?? undefined;
  }
  await tx.rental.update({ where: { id: rentalId }, data: { pricing: nextPricing } });
}

/** Soft delete (ver `CashMovement.deletedAt`), con el motivo en el historial. */
export async function applyMovementDelete(
  tx: Tx,
  existing: CashMovement,
  note: string,
  editor: Actor,
  approver?: Actor,
) {
  const actor = approver ?? editor;
  const changes: CashMovementFieldChange[] = [{ field: "Motivo", from: "—", to: note }];
  await tx.cashMovement.update({
    where: { id: existing.id },
    data: { deletedAt: new Date(), deletedById: actor.id, deletedByName: actor.name },
  });
  await tx.cashMovementEdit.create({
    data: {
      cashMovementId: existing.id,
      action: "deleted",
      changes,
      editedById: editor.id,
      editedByName: editor.name,
      approvedByName: approver?.name ?? null,
    },
  });
  // Un pedido que siga pendiente sobre este movimiento ya no tiene sentido.
  await tx.cashMovementChangeRequest.updateMany({
    where: { cashMovementId: existing.id, status: "pending" },
    data: {
      status: "cancelled",
      resolvedAt: new Date(),
      resolvedById: actor.id,
      resolvedByName: actor.name,
      resolutionNote: "Se eliminó el movimiento.",
    },
  });
  // Si este movimiento generó un egreso de comisión, se va con él.
  if (actor.id) await deleteCommissionOf(tx, existing.id, { id: actor.id, name: actor.name });
  if (existing.rentalId) {
    await removeRentalPaymentLine(tx, existing.rentalId, existing.id);
    await autoUnverifyRental(tx, existing.rentalId, "Se eliminó un movimiento de Caja de la reserva.");
  }
  if (existing.roomBookingId) {
    await autoUnverifyRoomBooking(tx, existing.roomBookingId, "Se eliminó un movimiento de Caja de la reserva.");
  }
}

/**
 * Corrección de fecha, categoría y/o detalle de un movimiento (v190, la usa
 * `update_cash_movement` para conciliar). Nunca toca monto, cuenta ni tipo,
 * así que no recalcula ni crea comisiones ni pasa por Facturación; solo, si el
 * egreso pasa a una categoría de comisiones, elimina la que tenía (v195). Si cambia
 * la fecha, la comisión automática vinculada se mueve al mismo momento (las
 * dos caen en el mismo día en Caja y Reportes, como al cargarlas). `recordedAt`
 * conserva cuándo se cargó de verdad. Todo queda en el historial con el
 * motivo. Devuelve los cambios (vacío = no había nada que cambiar).
 */
export type MovementDetailsEdit = {
  createdAt?: Date;
  category?: { id: string; name: string };
  description?: string;
};

export async function applyMovementDetailsEdit(
  tx: Tx,
  existing: CashMovement,
  edit: MovementDetailsEdit,
  reason: string,
  editor: Actor & { apiTokenId?: string | null },
): Promise<CashMovementFieldChange[]> {
  const changes: CashMovementFieldChange[] = [];
  const data: Prisma.CashMovementUncheckedUpdateInput = {};
  const dateChanged = edit.createdAt != null && edit.createdAt.getTime() !== existing.createdAt.getTime();
  if (dateChanged) {
    changes.push({ field: "Fecha", from: formatDateTime(existing.createdAt), to: formatDateTime(edit.createdAt!) });
    data.createdAt = edit.createdAt;
    data.recordedAt = existing.recordedAt ?? existing.createdAt;
  }
  if (edit.category && edit.category.id !== existing.categoryId) {
    changes.push({ field: "Categoría", from: existing.categoryName ?? "—", to: edit.category.name });
    data.categoryId = edit.category.id;
    data.categoryName = edit.category.name;
  }
  if (edit.description != null && edit.description !== existing.description) {
    changes.push({ field: "Detalle", from: existing.description, to: edit.description });
    data.description = edit.description;
  }
  if (changes.length === 0) return changes;

  const log = (cashMovementId: string, rows: CashMovementFieldChange[]) =>
    tx.cashMovementEdit.create({
      data: {
        cashMovementId,
        action: "updated",
        changes: [...rows, { field: "Motivo", from: "—", to: reason }],
        editedById: editor.id,
        editedByName: editor.name,
        apiTokenId: editor.apiTokenId ?? null,
      },
    });

  await tx.cashMovement.update({ where: { id: existing.id }, data });
  await log(existing.id, changes);

  // Pasar a una categoría de comisiones elimina la comisión automática (v195).
  if (data.categoryId != null) {
    await removeSkippedExpenseCommission(tx, existing.id, { id: editor.id, name: editor.name });
  }

  // La comisión de un cheque diferido (v205) va en la fecha de cobro, no en la
  // de emisión: cambiar la emisión no la mueve.
  if (dateChanged && !existing.debitDate) {
    const commission = await tx.cashMovement.findFirst({ where: { commissionSourceId: existing.id, deletedAt: null } });
    if (commission && commission.createdAt.getTime() !== edit.createdAt!.getTime()) {
      // Una comisión nace con la fecha de su origen y sin `recordedAt`: si el
      // origen se cargó con fecha anterior, se cargó de verdad cuando él.
      const commissionLoadedAt = commission.recordedAt ?? existing.recordedAt ?? commission.createdAt;
      await tx.cashMovement.update({
        where: { id: commission.id },
        data: { createdAt: edit.createdAt, recordedAt: commissionLoadedAt },
      });
      await log(commission.id, [
        { field: "Fecha", from: formatDateTime(commission.createdAt), to: formatDateTime(edit.createdAt!) },
      ]);
    }
  }
  return changes;
}
