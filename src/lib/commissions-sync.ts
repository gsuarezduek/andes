import "server-only";
import type { Prisma } from "@prisma/client";
import {
  computeCommission,
  expenseSkipsCommission,
  resolveExpenseCommissionConfig,
  type ResolvedCommissionConfig,
} from "@/lib/commissions";
import { formatMoney } from "@/lib/contract";
import { formatDate } from "@/lib/datetime";
import type { Currency } from "@/lib/currency";

type Tx = Prisma.TransactionClient;

/**
 * Categorías de comisiones (v184): las que alguna cuenta tiene como categoría
 * de su comisión automática, por ingreso o por egreso. Un egreso cargado en
 * una de ellas ya es una comisión: no genera otra (`expenseSkipsCommission`).
 * Sirve también al formulario de «+ Egreso», que tilda «Sin comisión
 * automática» al elegir una de estas.
 */
export async function getCommissionCategoryIds(db: Pick<Tx, "paymentMethod">): Promise<Set<string>> {
  const rows = await db.paymentMethod.findMany({
    where: { OR: [{ commissionCategoryId: { not: null } }, { expenseCommissionCategoryId: { not: null } }] },
    select: { commissionCategoryId: true, expenseCommissionCategoryId: true },
  });
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.commissionCategoryId) ids.add(r.commissionCategoryId);
    if (r.expenseCommissionCategoryId) ids.add(r.expenseCommissionCategoryId);
  }
  return ids;
}

/** Categoría de egreso para el formulario de Caja: `isCommission` tilda «Sin comisión automática» (v184). */
export type ExpenseCategoryOption = { id: string; name: string; isCommission: boolean };

/** Categorías activas de egreso, en orden, marcando las de comisiones. */
export async function getExpenseCategoryOptions(
  db: Pick<Tx, "paymentMethod" | "cashMovementCategory">,
): Promise<ExpenseCategoryOption[]> {
  const [categories, commissionIds] = await Promise.all([
    db.cashMovementCategory.findMany({ where: { active: true }, orderBy: { ordering: "asc" }, select: { id: true, name: true } }),
    getCommissionCategoryIds(db),
  ]);
  return categories.map((c) => ({ ...c, isCommission: commissionIds.has(c.id) }));
}

/** Quién dispara el cambio (para la auditoría). `id: null` = automático (ej. sync de VikRentCar). */
export type CommissionActor = { id: string | null; name: string | null };

const DESCRIPTION_MAX = 500;

// `createdAt`: la comisión toma la fecha del movimiento que la origina (que
// puede estar cargado con otra fecha que la de hoy, v163), así cae en el mismo
// día/mes en Caja y Reportes. Un cheque diferido (v205) la genera en su fecha
// de cobro: la comisión lleva `debitDate` y `createdAt` en ese día, y queda
// pendiente de débito junto con el cheque.
type CommissionSource = { description: string; amount: number; currency: Currency; createdAt: Date; debitDate: Date | null };

const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * `createIfMissing: false` (v190): desde una edición, la comisión que ya
 * existe se recalcula o se elimina, pero **nunca se crea una nueva**. Si el
 * movimiento no tenía comisión (porque se borró a mano, como la de un
 * rendimiento cargado como ingreso, o porque la cuenta no tenía), editarlo no
 * se la agrega.
 */
export type CommissionSyncOptions = { createIfMissing?: boolean };

/**
 * Deja el egreso derivado de una comisión en el estado que corresponde hoy:
 * lo crea si el origen es elegible y todavía no existe, lo recalcula si
 * cambió (monto, moneda, cuenta o categoría) y lo elimina si ya no
 * corresponde. Idempotente: si ya está bien, no toca nada. Compartido por
 * `syncCommission` (comisión por ingreso) y `syncExpenseCommission` (comisión
 * por egreso) — cada una decide su propia elegibilidad y de dónde sale
 * `config`, esto solo escribe el resultado. Corre dentro de la transacción
 * del llamador para quedar atómico con el movimiento que la origina.
 */
async function applyCommission(
  tx: Tx,
  sourceId: string,
  eligible: boolean,
  source: CommissionSource,
  config: ResolvedCommissionConfig | null,
  method: { id: string; name: string } | null,
  actor: CommissionActor,
  notApplicableReason: string,
  options: CommissionSyncOptions,
): Promise<void> {
  const existing = await tx.cashMovement.findFirst({ where: { commissionSourceId: sourceId, deletedAt: null } });

  const amount =
    eligible && config && method
      ? computeCommission({ amount: source.amount, currency: source.currency }, { percent: config.percent, fixed: config.fixed })
      : null;

  if (amount == null || !method || !config) {
    if (existing) await softDelete(tx, existing.id, actor, notApplicableReason);
    return;
  }

  const category = config.category;
  if (!existing) {
    if (options.createIfMissing === false) return;
    await tx.cashMovement.create({
      data: {
        type: "expense",
        description: `Comisión ${method.name} — ${source.description}`.slice(0, DESCRIPTION_MAX),
        amount,
        currency: source.currency,
        paymentMethodId: method.id,
        paymentMethodName: method.name,
        categoryId: category?.id ?? null,
        categoryName: category?.name ?? null,
        commissionSourceId: sourceId,
        createdAt: source.debitDate ?? source.createdAt,
        debitDate: source.debitDate,
        createdById: actor.id,
        createdByName: actor.name,
      },
    });
    return;
  }

  const changes: { field: string; from: string; to: string }[] = [];
  if (Number(existing.amount) !== amount) {
    changes.push({
      field: "Monto",
      from: formatMoney(Number(existing.amount), existing.currency),
      to: formatMoney(amount, source.currency),
    });
  }
  if (existing.currency !== source.currency) changes.push({ field: "Moneda", from: existing.currency, to: source.currency });
  if (existing.paymentMethodId !== method.id) {
    changes.push({ field: "Origen", from: existing.paymentMethodName, to: method.name });
  }
  if ((existing.categoryId ?? null) !== (category?.id ?? null)) {
    changes.push({ field: "Categoría", from: existing.categoryName ?? "—", to: category?.name ?? "—" });
  }
  // Solo si el origen es un cheque (o lo era): la comisión sigue a su fecha de
  // cobro. Un movimiento común (sin `debitDate`) nunca le cambia la fecha.
  const debitChanged = !sameTime(existing.debitDate, source.debitDate);
  if (debitChanged) {
    changes.push({
      field: "Fecha de cobro",
      from: existing.debitDate ? formatDate(existing.debitDate) : "—",
      to: source.debitDate ? formatDate(source.debitDate) : "—",
    });
  }
  if (changes.length === 0) return;

  await tx.cashMovement.update({
    where: { id: existing.id },
    data: {
      amount,
      currency: source.currency,
      paymentMethodId: method.id,
      paymentMethodName: method.name,
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
      ...(debitChanged ? { debitDate: source.debitDate, createdAt: source.debitDate ?? source.createdAt } : {}),
    },
  });
  await tx.cashMovementEdit.create({
    data: {
      cashMovementId: existing.id,
      action: "updated",
      changes,
      editedById: actor.id,
      editedByName: actor.name,
    },
  });
}

/**
 * Comisión por ingreso (ver `PaymentMethod.commissionPercent`). Solo
 * ingresos reales: no aplica a garantías, a egresos, ni a ingresos sin medio
 * de pago confirmado (los importados de VikRentCar sin resolver — se llama de
 * nuevo cuando alguien confirma el medio). El egreso sale de la misma cuenta
 * que recibió el ingreso, sin reserva vinculada, y apunta al ingreso vía
 * `commissionSourceId`.
 */
export async function syncCommission(
  tx: Tx,
  incomeId: string,
  actor: CommissionActor,
  options: CommissionSyncOptions = {},
): Promise<void> {
  const income = await tx.cashMovement.findUnique({
    where: { id: incomeId },
    include: { paymentMethod: { include: { commissionCategory: { select: { id: true, name: true } } } } },
  });
  if (!income) return;

  const method = income.paymentMethod;
  const eligible =
    income.type === "income" &&
    !income.deletedAt &&
    !income.isGuarantee &&
    !income.needsConfirmation &&
    method != null;
  const config: ResolvedCommissionConfig | null = method
    ? {
        percent: method.commissionPercent != null ? Number(method.commissionPercent) : null,
        fixed: method.commissionFixed != null ? Number(method.commissionFixed) : null,
        category: method.commissionCategory,
      }
    : null;

  await applyCommission(
    tx,
    incomeId,
    eligible,
    {
      description: income.description,
      amount: Number(income.amount),
      currency: income.currency,
      createdAt: income.createdAt,
      debitDate: income.debitDate,
    },
    config,
    method,
    actor,
    "Ya no corresponde comisión para el ingreso que la originó",
    options,
  );
}

/**
 * Comisión por egreso (ver `PaymentMethod.expenseCommissionMode`). Mismo
 * mecanismo que la comisión por ingreso, pero sobre un Egreso: Movimientos →
 * +Egreso, "+ Pago" a un Proveedor y un egreso cargado a un Asociado pasan
 * todos por `createCashMovement`/`updateCashMovement`, así que no hace falta
 * tocar nada puntual de cada uno. No aplica a garantías (devolver un depósito
 * no es un gasto del negocio) ni a un egreso que ya es, a su vez, la comisión
 * de otro movimiento (`commissionSourceId` no nulo) — una comisión nunca
 * genera su propia comisión, evita encadenarse sola. Tampoco a un egreso de
 * una categoría de comisiones ni a uno marcado «Sin comisión automática»
 * (v184, `expenseSkipsCommission`). Los rendimientos de fondos no pasan por
 * acá: son `FundMovement`, no movimientos de Caja.
 */
export async function syncExpenseCommission(
  tx: Tx,
  expenseId: string,
  actor: CommissionActor,
  options: CommissionSyncOptions = {},
): Promise<void> {
  const expense = await tx.cashMovement.findUnique({
    where: { id: expenseId },
    include: {
      paymentMethod: {
        include: {
          commissionCategory: { select: { id: true, name: true } },
          expenseCommissionCategory: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!expense) return;

  const method = expense.paymentMethod;
  const eligible =
    expense.type === "expense" &&
    !expense.deletedAt &&
    !expense.isGuarantee &&
    expense.commissionSourceId == null &&
    !expenseSkipsCommission(expense, await getCommissionCategoryIds(tx)) &&
    method != null;
  const config: ResolvedCommissionConfig | null = method
    ? resolveExpenseCommissionConfig({
        expenseCommissionMode: method.expenseCommissionMode,
        commissionPercent: method.commissionPercent != null ? Number(method.commissionPercent) : null,
        commissionFixed: method.commissionFixed != null ? Number(method.commissionFixed) : null,
        commissionCategory: method.commissionCategory,
        expenseCommissionPercent: method.expenseCommissionPercent != null ? Number(method.expenseCommissionPercent) : null,
        expenseCommissionFixed: method.expenseCommissionFixed != null ? Number(method.expenseCommissionFixed) : null,
        expenseCommissionCategory: method.expenseCommissionCategory,
      })
    : null;

  await applyCommission(
    tx,
    expenseId,
    eligible,
    {
      description: expense.description,
      amount: Number(expense.amount),
      currency: expense.currency,
      createdAt: expense.createdAt,
      debitDate: expense.debitDate,
    },
    config,
    method,
    actor,
    "Ya no corresponde comisión para el egreso que la originó",
    options,
  );
}

/**
 * Al cambiarle la categoría a un egreso (v195): si ahora no lleva comisión
 * (categoría de comisiones o «Sin comisión automática», `expenseSkipsCommission`),
 * elimina la comisión automática que ya tenía. Nunca crea ni recalcula: pasar
 * a otra categoría cualquiera no toca nada, así una corrección de categoría no
 * le cambia la comisión a un movimiento viejo.
 */
export async function removeSkippedExpenseCommission(tx: Tx, expenseId: string, actor: CommissionActor): Promise<void> {
  const expense = await tx.cashMovement.findUnique({
    where: { id: expenseId },
    select: { type: true, skipCommission: true, categoryId: true },
  });
  if (!expense || expense.type !== "expense") return;
  if (!expenseSkipsCommission(expense, await getCommissionCategoryIds(tx))) return;
  const existing = await tx.cashMovement.findFirst({ where: { commissionSourceId: expenseId, deletedAt: null } });
  if (existing) await softDelete(tx, existing.id, actor, "El egreso que la originó pasó a una categoría de comisiones");
}

/**
 * Elimina (soft delete) el egreso de comisión derivado de un movimiento (de
 * ingreso o de egreso) que se está borrando — la comisión no tiene sentido
 * sin el movimiento que la originó.
 */
export async function deleteCommissionOf(tx: Tx, movementId: string, actor: CommissionActor): Promise<void> {
  const existing = await tx.cashMovement.findFirst({ where: { commissionSourceId: movementId, deletedAt: null } });
  if (existing) await softDelete(tx, existing.id, actor, "Se eliminó el movimiento que originó esta comisión");
}

async function softDelete(tx: Tx, id: string, actor: CommissionActor, reason: string): Promise<void> {
  await tx.cashMovement.update({
    where: { id },
    data: { deletedAt: new Date(), deletedById: actor.id, deletedByName: actor.name },
  });
  await tx.cashMovementEdit.create({
    data: {
      cashMovementId: id,
      action: "deleted",
      changes: [{ field: "Motivo", from: "—", to: reason }],
      editedById: actor.id,
      editedByName: actor.name,
    },
  });
}
