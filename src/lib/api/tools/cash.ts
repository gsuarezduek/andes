import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCashPeriodDetail, getGuarantees, getOwnAccountBalances, type CashMovementRow } from "@/lib/cash";
import { expandAccountIds, filterCashMovements } from "@/lib/cash-movement-filter";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { getExpenseCategoryOptions } from "@/lib/commissions-sync";
import { isGuaranteeInPeriod, summarizeGuarantees } from "@/lib/guarantee-filter";
import { sumByCurrency } from "@/lib/currency";
import { assertRange, dayKey, defineTool, ToolInputError, totalsView, when } from "@/lib/api/tool-kit";
import { getChecks } from "@/lib/deferred-checks-server";
import { groupChecksByWeek, type CheckStatus } from "@/lib/deferred-check";
import { formatDateInput } from "@/lib/datetime";
import { CURRENCIES, emptyCurrencyTotals, subtractCurrencyTotals } from "@/lib/currency";

/** Caja para agentes (v165): cuentas, saldos, movimientos y garantías. */

export function movementView(m: CashMovementRow) {
  return {
    id: m.id,
    date: when(m.createdAt),
    type: m.type,
    description: m.description,
    amount: m.amount,
    currency: m.currency,
    account: { id: m.paymentMethodId, name: m.paymentMethodName, note: m.paymentMethodNote },
    recipient: m.recipientPaymentMethodName
      ? { id: m.recipientPaymentMethodId, name: m.recipientPaymentMethodName, note: m.recipientPaymentMethodNote }
      : null,
    category: m.categoryName,
    rental: m.rentalId ? { id: m.rentalId, client: m.rentalClientName, booking_id: m.rentalBookingId } : null,
    room_booking: m.roomBookingId ? { id: m.roomBookingId, label: m.roomBookingLabel } : null,
    is_commission: m.isCommission,
    needs_confirmation: m.needsConfirmation,
    invoicing: m.needsInvoice ? { invoiced_at: when(m.invoicedAt), name: m.invoicingName, cuit: m.invoicingCuit } : null,
    created_by: m.createdByName,
    // Cuándo se cargó de verdad, si se cargó con una fecha anterior (v163).
    recorded_at: when(m.recordedAt),
    // Nombre del token si lo cargó un agente por la API (v167).
    created_via_agent: m.apiTokenName,
    // Cheque diferido (v205): `date` es la emisión (la del gasto); el saldo de
    // la cuenta usa `debit_date`. La comisión de un cheque trae `debit_date`
    // (la del cheque) y `check_status` null.
    check_number: m.checkNumber,
    issue_date: m.isCheck ? formatDateInput(m.createdAt) : null,
    debit_date: m.debitDate ? formatDateInput(m.debitDate) : null,
    check_status: m.checkStatus,
    pending_debit: m.pendingDebit,
  };
}

const listAccounts = defineTool({
  name: "list_accounts",
  title: "Cuentas y medios de pago",
  description:
    "Lista las cuentas de Caja (medios de pago): propias (own), de asociados (associate), de proveedores (provider) y gastos varios (misc), con su cuenta principal si es una subcuenta. Sirve para filtrar list_cash_movements por cuenta y para elegir la cuenta al cargar un movimiento (las Bitcoin no reciben ingresos ni egresos).",
  input: z.object({
    include_inactive: z.boolean().default(false).describe("Incluir las cuentas desactivadas"),
  }),
  async run(args, actor) {
    const hidden = await financeOnlyAccountIds(actor.canSeeFinanceOnly);
    const methods = await prisma.paymentMethod.findMany({
      where: { ...(args.include_inactive ? {} : { active: true }), ...(hidden.length ? { id: { notIn: hidden } } : {}) },
      orderBy: [{ ownership: "asc" }, { ordering: "asc" }],
      select: { id: true, name: true, ownership: true, parentId: true, active: true, isBitcoin: true, requiresNote: true },
    });
    return {
      accounts: methods.map((m) => ({
        id: m.id,
        name: m.name,
        ownership: m.ownership,
        parent_id: m.parentId,
        active: m.active,
        is_bitcoin: m.isBitcoin,
        // Al cargar un movimiento con esta cuenta hay que aclarar a dónde fue (`account_note`).
        requires_note: m.requiresNote,
      })),
    };
  },
});

const getAccountBalances = defineTool({
  name: "get_account_balances",
  title: "Saldos de las cuentas propias",
  description:
    "Saldo actual de cada cuenta propia, igual que Caja → Saldos (movimientos + traspasos + ajustes + arqueos + rendimientos de fondos). Pesos y dólares van separados, nunca sumados. Incluye cuánto está en fondos de inversión y en garantías activas (ambos ya están dentro del saldo) y los ingresos/egresos del mes en curso. yields_on_balance: true = todo el saldo de la cuenta rinde, sin fondo aparte (ej. Mercado Pago): in_investment_funds viene null, pero acepta create_fund_yield. pending_checks: cheques diferidos (con su comisión) cuya fecha de cobro todavía no llegó; NO están restados de balance. projected_balance = balance − pending_checks.",
  input: z.object({}),
  async run(_args, actor) {
    const accounts = await getOwnAccountBalances(actor.canSeeFinanceOnly);
    return {
      as_of: when(new Date()),
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        balance: totalsView(a.balance),
        in_investment_funds: a.investedBalance ? totalsView(a.investedBalance) : null,
        // Todo el saldo rinde, sin fondo aparte (v191): acepta create_fund_yield.
        yields_on_balance: a.yieldsOnBalance,
        in_active_guarantees: totalsView(a.guaranteeBalance),
        pending_checks: totalsView(a.pendingChecks),
        pending_check_count: a.pendingCheckCount,
        projected_balance: totalsView(subtractCurrencyTotals(a.balance, a.pendingChecks)),
        month_income: totalsView(a.monthIncome),
        month_expense: totalsView(a.monthExpense),
        subaccounts: a.subaccounts.map((s) => s.name),
      })),
    };
  },
});

const listCashMovements = defineTool({
  name: "list_cash_movements",
  title: "Movimientos de Caja",
  description:
    "Ingresos y egresos de Caja entre dos fechas (igual que Caja → Movimientos; sin garantías, que van en list_guarantees). La fecha es la del movimiento (hora de Mendoza); en un cheque diferido es la de emisión, y check_number, debit_date (cobro, la que usa el saldo) y check_status (pending, debited o voided) vienen completos. Devuelve los totales por moneda (pesos y dólares nunca se suman) y la lista, del más nuevo al más viejo. Un cheque anulado está eliminado: no suma en los totales y solo aparece con include_voided_checks.",
  input: z.object({
    from: dayKey("Desde"),
    to: dayKey("Hasta"),
    type: z.enum(["all", "income", "expense"]).default("all").describe("Solo ingresos, solo egresos o ambos"),
    account_ids: z
      .array(z.string())
      .optional()
      .describe("Filtrar por cuentas (ids de list_accounts). Una principal incluye sus subcuentas; un egreso entra por origen o destino."),
    category_id: z.string().optional().describe("Categoría de egreso (\"__none__\" = sin categoría)"),
    limit: z.number().int().min(1).max(2000).default(500).describe("Máximo de movimientos en la lista (los totales cuentan todos)"),
    only_this_agent: z
      .boolean()
      .default(false)
      .describe("Solo los que cargó este mismo token (para revisar o borrar lo que cargaste)"),
    include_voided_checks: z
      .boolean()
      .default(false)
      .describe("Sumar a la lista (no a los totales) los cheques anulados con fecha de emisión en el rango, con check_status voided"),
  }),
  async run(args, actor) {
    assertRange(args.from, args.to);
    const [detail, methods] = await Promise.all([
      getCashPeriodDetail({ kind: "date", from: args.from, to: args.to }, actor.canSeeFinanceOnly),
      args.account_ids?.length
        ? prisma.paymentMethod.findMany({ select: { id: true, parentId: true } })
        : Promise.resolve([]),
    ]);
    const filtered = filterCashMovements(detail, {
      accountIds: expandAccountIds(args.account_ids ?? [], methods),
      categoryId: args.category_id,
      type: args.type,
    });
    const mine = (m: CashMovementRow) => !args.only_this_agent || m.apiTokenId === actor.tokenId;
    const incomes = filtered.incomes.filter(mine);
    const expenses = filtered.expenses.filter(mine);
    const all = [...incomes, ...expenses].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const income = sumByCurrency(incomes);
    const expense = sumByCurrency(expenses);
    // Cheques anulados (eliminados), aparte: no suman.
    const voided =
      args.include_voided_checks && args.type !== "income"
        ? (await getChecks({ status: "voided", canSeeFinanceOnly: actor.canSeeFinanceOnly, accountIds: args.account_ids }))
            .filter((c) => {
              const key = formatDateInput(c.issueDate);
              return key >= args.from && key <= args.to;
            })
            .map(checkView)
        : [];
    return {
      from: args.from,
      to: args.to,
      totals: {
        income: totalsView(income),
        expense: totalsView(expense),
        net: { ars: income.ars - expense.ars, usd: income.usd - expense.usd },
        income_count: incomes.length,
        expense_count: expenses.length,
      },
      truncated: all.length > args.limit,
      movements: all.slice(0, args.limit).map(movementView),
      ...(args.include_voided_checks ? { voided_checks: voided } : {}),
    };
  },
});

function checkView(c: Awaited<ReturnType<typeof getChecks>>[number]) {
  return {
    id: c.id,
    check_number: c.checkNumber,
    description: c.description,
    recipient: c.recipientName,
    account: { id: c.accountId, name: c.accountName },
    category: c.categoryName,
    amount: c.amount,
    currency: c.currency,
    commission: c.commission,
    issue_date: formatDateInput(c.issueDate),
    debit_date: formatDateInput(c.debitDate),
    check_status: c.status,
    debit_confirmed: c.debitConfirmedAt ? { at: when(c.debitConfirmedAt), by: c.debitConfirmedByName } : null,
    voided: c.voidedAt ? { at: when(c.voidedAt), reason: c.voidReason } : null,
    created_by: c.createdByName,
  };
}

const listPendingChecks = defineTool({
  name: "list_pending_checks",
  title: "Cheques diferidos pendientes de débito",
  description:
    "Cheques diferidos (egresos pagados con cheque), igual que Caja → Cheques diferidos. Un cheque resta del saldo de su cuenta en la fecha de cobro (debit_date), no en la de emisión (issue_date, la del gasto en Reportes); hasta entonces está pending y no cuenta en el saldo real ni en los arqueos. Al llegar el día pasa solo a debited. Por defecto los pendientes, del cobro más cercano al más lejano, con el total por moneda y por semana de cobro (lunes a domingo; incluye la comisión automática de cada cheque, que se debita con él). Para corregir la fecha de cobro: update_check_debit_date.",
  input: z.object({
    status: z
      .enum(["pending", "debited", "voided", "all"])
      .default("pending")
      .describe("pending: todavía no debitados; debited: fecha de cobro ya llegada; voided: anulados"),
    account_ids: z
      .array(z.string())
      .optional()
      .describe("Filtrar por cuenta de origen (ids de list_accounts); una principal incluye sus subcuentas"),
    from: dayKey("Fecha de cobro desde").optional(),
    to: dayKey("Fecha de cobro hasta").optional(),
    limit: z.number().int().min(1).max(1000).default(300),
  }),
  async run(args, actor) {
    if (args.from && args.to && args.from > args.to) throw new ToolInputError("`from` no puede ser posterior a `to`.");
    const checks = await getChecks({
      status: args.status as CheckStatus | "all",
      accountIds: args.account_ids,
      from: args.from,
      to: args.to,
      canSeeFinanceOnly: actor.canSeeFinanceOnly,
      order: args.status === "pending" ? "asc" : "desc",
      limit: args.limit + 1,
    });
    const list = checks.slice(0, args.limit);
    const debitOf = (c: (typeof list)[number]) => c.amount + (c.commission ?? 0);
    const total = emptyCurrencyTotals();
    for (const c of list) total[c.currency] += debitOf(c);
    for (const cur of CURRENCIES) total[cur] = Math.round(total[cur] * 100) / 100;
    return {
      status: args.status,
      count: list.length,
      truncated: checks.length > args.limit,
      // Cheque + comisión: lo que el banco debita.
      total: totalsView(total),
      by_week: groupChecksByWeek(list, debitOf).map((w) => ({
        week_start: w.start,
        week_end: w.end,
        count: w.items.length,
        total: totalsView(w.total),
      })),
      checks: list.map(checkView),
    };
  },
});

const listGuarantees = defineTool({
  name: "list_guarantees",
  title: "Garantías",
  description:
    "Garantías/depósitos de clientes (Caja → Garantías): activas (en poder de la empresa) y resueltas (devueltas y/o cobradas). Se puede filtrar por fecha de toma o de resolución. Devuelve el total en poder de la empresa hoy, el resumen tomado/cobrado/devuelto de lo filtrado y la lista.",
  input: z.object({
    status: z.enum(["all", "active", "resolved"]).default("all"),
    from: dayKey("Desde").optional(),
    to: dayKey("Hasta").optional(),
    date_basis: z
      .enum(["taken", "resolved"])
      .default("taken")
      .describe("Qué fecha mira el filtro: la de toma o la de resolución (una activa no tiene fecha de resolución)"),
  }),
  async run(args, actor) {
    if (args.from && args.to && args.from > args.to) throw new ToolInputError("`from` no puede ser posterior a `to`.");
    const guarantees = await getGuarantees(actor.canSeeFinanceOnly);
    const period = args.from || args.to ? { kind: "range" as const, from: args.from ?? "", to: args.to ?? "" } : { kind: "all" as const };
    const pool =
      args.status === "active"
        ? guarantees.active.map((g) => ({ ...g, derived: [] as CashMovementRow[] }))
        : args.status === "resolved"
          ? guarantees.history
          : [...guarantees.active.map((g) => ({ ...g, derived: [] as CashMovementRow[] })), ...guarantees.history];
    const list = pool
      .filter((g) => isGuaranteeInPeriod(g, period, args.date_basis))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const summary = summarizeGuarantees(list);
    return {
      held_today: totalsView(guarantees.activeTotal),
      summary: {
        count: summary.count,
        taken: totalsView(summary.taken),
        charged: totalsView(summary.charged),
        returned: totalsView(summary.returned),
      },
      guarantees: list.map((g) => ({
        id: g.id,
        taken_at: when(g.createdAt),
        description: g.description,
        amount: g.amount,
        currency: g.currency,
        account: g.paymentMethodName,
        rental: g.rentalId ? { id: g.rentalId, client: g.rentalClientName, booking_id: g.rentalBookingId } : null,
        room_booking: g.roomBookingLabel,
        status: g.guaranteeResolvedAt ? "resolved" : "active",
        resolved_at: when(g.guaranteeResolvedAt),
        charged: g.guaranteeChargedAmount,
        returned: g.guaranteeReturnedAmount,
        resolved_by: g.guaranteeResolvedByName,
        created_by: g.createdByName,
        resulting_movements: g.derived.map(movementView),
      })),
    };
  },
});

const listExpenseCategories = defineTool({
  name: "list_expense_categories",
  title: "Categorías de egreso",
  description:
    "Categorías activas de los egresos de Caja (para filtrar list_cash_movements o elegir la categoría al cargar un egreso). is_commission: es una categoría de comisiones; un egreso cargado en ella no genera comisión automática.",
  input: z.object({}),
  async run() {
    const categories = await getExpenseCategoryOptions(prisma);
    return { categories: categories.map((c) => ({ id: c.id, name: c.name, is_commission: c.isCommission })) };
  },
});

export const CASH_TOOLS = [
  listCashMovements,
  getAccountBalances,
  listAccounts,
  listExpenseCategories,
  listGuarantees,
  listPendingChecks,
];
