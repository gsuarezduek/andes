import "server-only";
import { z } from "zod";
import type { Prisma, RentalStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCashPeriodDetail, getGuarantees, getOwnAccountBalances, type CashMovementRow } from "@/lib/cash";
import { expandAccountIds, filterCashMovements } from "@/lib/cash-movement-filter";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { isGuaranteeInPeriod, summarizeGuarantees } from "@/lib/guarantee-filter";
import { computeRentalPayments } from "@/lib/rental-payments";
import { sumByCurrency, type CurrencyTotals } from "@/lib/currency";
import { formatDateTime, mendozaWallTimeToUtc } from "@/lib/datetime";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import type { ContractPricing, RentalPayment } from "@/lib/contract";
import type { ApiActor } from "@/lib/api/auth";

/**
 * Herramientas de solo lectura de la API para agentes (v165). Una sola
 * definición que exponen el servidor MCP (`/api/mcp`, `tools/list` y
 * `tools/call`) y el REST (`/api/v1/<herramienta>`). Ninguna escribe nada.
 *
 * Todas reusan las mismas consultas que las pantallas (`getCashPeriodDetail`,
 * `getOwnAccountBalances`, `getGuarantees`, `computeRentalPayments`), así lo
 * que ve un agente coincide con lo que ve la app, y respetan las cuentas
 * "Solo Finanzas" según el usuario del token.
 */

export type ReadTool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  run: (args: never, actor: ApiActor) => Promise<unknown>;
};

function defineTool<S extends z.ZodObject>(tool: {
  name: string;
  title: string;
  description: string;
  input: S;
  run: (args: z.output<S>, actor: ApiActor) => Promise<unknown>;
}): ReadTool {
  return tool as unknown as ReadTool;
}

/** Error de uso que se le devuelve tal cual al agente (no es una falla del servidor). */
export class ToolInputError extends Error {}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const dayKey = (what: string) =>
  z.string().regex(DAY_KEY, "Formato YYYY-MM-DD").describe(`${what} (YYYY-MM-DD, día en hora de Mendoza, inclusive)`);

const MAX_RANGE_DAYS = 366;

function assertRange(from: string, to: string): void {
  if (from > to) throw new ToolInputError("`from` no puede ser posterior a `to`.");
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (days > MAX_RANGE_DAYS) throw new ToolInputError(`El rango no puede superar ${MAX_RANGE_DAYS} días.`);
}

function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** [inicio, fin) en UTC de un rango de días de Mendoza. */
function dayRangeUtc(from: string, to: string): { start: Date; end: Date } {
  return { start: mendozaWallTimeToUtc(`${from}T00:00`), end: mendozaWallTimeToUtc(`${addDays(to, 1)}T00:00`) };
}

function when(d: Date | null): { iso: string; local: string } | null {
  return d ? { iso: d.toISOString(), local: formatDateTime(d) } : null;
}

function appUrl(path: string): string | null {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  return base ? `${base}${path}` : null;
}

// --- Caja ------------------------------------------------------------------

function movementView(m: CashMovementRow) {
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
  };
}

function totalsView(t: CurrencyTotals) {
  return { ars: t.ars, usd: t.usd };
}

const listAccounts = defineTool({
  name: "list_accounts",
  title: "Cuentas y medios de pago",
  description:
    "Lista las cuentas de Caja (medios de pago): propias (own), de asociados (associate), de proveedores (provider) y gastos varios (misc), con su cuenta principal si es una subcuenta. Sirve para filtrar list_cash_movements por cuenta.",
  input: z.object({
    include_inactive: z.boolean().default(false).describe("Incluir las cuentas desactivadas"),
  }),
  async run(args, actor) {
    const hidden = await financeOnlyAccountIds(actor.canSeeFinanceOnly);
    const methods = await prisma.paymentMethod.findMany({
      where: { ...(args.include_inactive ? {} : { active: true }), ...(hidden.length ? { id: { notIn: hidden } } : {}) },
      orderBy: [{ ownership: "asc" }, { ordering: "asc" }],
      select: { id: true, name: true, ownership: true, parentId: true, active: true, isBitcoin: true },
    });
    return {
      accounts: methods.map((m) => ({
        id: m.id,
        name: m.name,
        ownership: m.ownership,
        parent_id: m.parentId,
        active: m.active,
        is_bitcoin: m.isBitcoin,
      })),
    };
  },
});

const getAccountBalances = defineTool({
  name: "get_account_balances",
  title: "Saldos de las cuentas propias",
  description:
    "Saldo actual de cada cuenta propia, igual que Caja → Saldos (movimientos + traspasos + ajustes + arqueos + rendimientos de fondos). Pesos y dólares van separados, nunca sumados. Incluye cuánto está en fondos de inversión y en garantías activas (ambos ya están dentro del saldo) y los ingresos/egresos del mes en curso.",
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
        in_active_guarantees: totalsView(a.guaranteeBalance),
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
    "Ingresos y egresos de Caja entre dos fechas (igual que Caja → Movimientos; sin garantías, que van en list_guarantees). La fecha es la del movimiento (hora de Mendoza). Devuelve los totales por moneda (pesos y dólares nunca se suman) y la lista, del más nuevo al más viejo.",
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
  }),
  async run(args, actor) {
    assertRange(args.from, args.to);
    const [detail, methods] = await Promise.all([
      getCashPeriodDetail({ kind: "date", from: args.from, to: args.to }, actor.canSeeFinanceOnly),
      args.account_ids?.length
        ? prisma.paymentMethod.findMany({ select: { id: true, parentId: true } })
        : Promise.resolve([]),
    ]);
    const { incomes, expenses } = filterCashMovements(detail, {
      accountIds: expandAccountIds(args.account_ids ?? [], methods),
      categoryId: args.category_id,
      type: args.type,
    });
    const all = [...incomes, ...expenses].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const income = sumByCurrency(incomes);
    const expense = sumByCurrency(expenses);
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

// --- Reservas ----------------------------------------------------------------

const RENTAL_STATUSES = ["reserved", "active", "finished", "cancelled", "out_of_service"] as const;

const RENTAL_INCLUDE = {
  vehicle: { select: { id: true, brand: true, model: true, plate: true, name: true } },
} satisfies Prisma.RentalInclude;

type RentalWithVehicle = Prisma.RentalGetPayload<{ include: typeof RENTAL_INCLUDE }>;

function rentalView(r: RentalWithVehicle) {
  const payments = computeRentalPayments(r);
  return {
    id: r.id,
    booking_id: r.wpBookingId,
    status: r.status,
    booking_confirmed: r.bookingConfirmed,
    origin: r.origin,
    language: r.language,
    client: { name: r.clientName, email: r.clientEmail, phone: r.clientPhone, country: r.clientCountry },
    vehicle: r.vehicle
      ? { id: r.vehicle.id, brand_model: vehicleBrandModel(r.vehicle), plate: r.vehicle.plate, nickname: r.vehicle.name }
      : null,
    booked_model: r.bookingModel,
    pickup: { at: when(r.startAt), place: r.bookingPickupPlace },
    return: { at: when(r.endAt), place: r.bookingReturnPlace },
    days: r.bookingDays,
    // En pesos. `total`: el del contrato si ya hay entrega, si no el de la web.
    payments: {
      total: payments.totalRef,
      paid: payments.paidSoFar,
      balance: payments.balance,
      has_contract: payments.hasContract,
      written_off: payments.writeOff ? { amount: payments.writeOff.amount, reason: payments.writeOff.reason } : null,
    },
    verified_at: when(r.verifiedAt),
    url: appUrl(`/rentals/${r.id}`),
  };
}

const listRentals = defineTool({
  name: "list_rentals",
  title: "Reservas de autos",
  description:
    "Reservas/alquileres de autos en un rango de fechas, con cliente, auto, retiro/devolución (hora de Mendoza) y pagos (total, pagado, saldo, en pesos). `date_field` decide qué fecha cae en el rango: retiro, devolución o cualquier día del alquiler (overlap).",
  input: z.object({
    from: dayKey("Desde"),
    to: dayKey("Hasta"),
    date_field: z.enum(["pickup", "return", "overlap"]).default("overlap"),
    status: z
      .array(z.enum(RENTAL_STATUSES))
      .optional()
      .describe("Estados a incluir (por defecto todos menos cancelled y out_of_service)"),
    search: z.string().trim().max(100).optional().describe("Busca por nombre del cliente, patente o N° de reserva de la web"),
    limit: z.number().int().min(1).max(1000).default(200),
  }),
  async run(args) {
    assertRange(args.from, args.to);
    const { start, end } = dayRangeUtc(args.from, args.to);
    const dateWhere: Prisma.RentalWhereInput =
      args.date_field === "pickup"
        ? { startAt: { gte: start, lt: end } }
        : args.date_field === "return"
          ? { endAt: { gte: start, lt: end } }
          : { startAt: { lt: end }, endAt: { gte: start } };
    const statuses: RentalStatus[] = args.status?.length ? args.status : ["reserved", "active", "finished"];
    const search = args.search;
    const bookingNumber = search && /^\d+$/.test(search) ? Number(search) : null;
    const where: Prisma.RentalWhereInput = {
      ...dateWhere,
      status: { in: statuses },
      ...(search
        ? {
            OR: [
              { clientName: { contains: search, mode: "insensitive" } },
              { vehicle: { plate: { contains: search, mode: "insensitive" } } },
              ...(bookingNumber !== null && bookingNumber <= 2_147_483_647 ? [{ wpBookingId: bookingNumber }] : []),
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.rental.findMany({ where, include: RENTAL_INCLUDE, orderBy: { startAt: "asc" }, take: args.limit }),
      prisma.rental.count({ where }),
    ]);
    return { from: args.from, to: args.to, total, truncated: total > rows.length, rentals: rows.map(rentalView) };
  },
});

const getRental = defineTool({
  name: "get_rental",
  title: "Detalle de una reserva",
  description:
    "Una reserva de auto por su id de Andes o su N° de reserva de la web, con las líneas de pago del contrato, los movimientos de Caja vinculados (incluidas garantías) y las notas de equipo sin resolver.",
  input: z.object({
    id: z.string().optional().describe("Id de Andes"),
    booking_id: z.number().int().positive().optional().describe("N° de reserva de la web (VikRentCar)"),
  }),
  async run(args, actor) {
    if (!args.id && !args.booking_id) throw new ToolInputError("Mandá `id` o `booking_id`.");
    const rental = await prisma.rental.findFirst({
      where: args.id ? { id: args.id } : { wpBookingId: args.booking_id },
      include: {
        ...RENTAL_INCLUDE,
        teamNotes: { where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, select: { text: true, createdByName: true, createdAt: true } },
      },
    });
    if (!rental) throw new ToolInputError("No hay ninguna reserva con ese id o número.");

    const hidden = await financeOnlyAccountIds(actor.canSeeFinanceOnly);
    const movements = await prisma.cashMovement.findMany({
      where: {
        rentalId: rental.id,
        deletedAt: null,
        type: { in: ["income", "expense"] },
        ...(hidden.length
          ? { OR: [{ paymentMethodId: null }, { paymentMethodId: { notIn: hidden } }] }
          : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        createdAt: true,
        type: true,
        description: true,
        amount: true,
        currency: true,
        paymentMethodName: true,
        isGuarantee: true,
        guaranteeResolvedAt: true,
        createdByName: true,
      },
    });
    const pricing = rental.pricing as ContractPricing | null;
    const lines: RentalPayment[] = pricing?.payments ?? [];

    return {
      ...rentalView(rental),
      booking_note: rental.bookingNote,
      contract_payments: lines.map((p) => ({
        method: p.methodName,
        amount: p.amount,
        charged: p.adjustedAmount,
        adjustment_percent: p.adjustmentPercent ?? null,
        usd_amount: p.usdAmount ?? null,
        exchange_rate: p.exchangeRate ?? null,
        is_guarantee: !!p.isGuarantee,
        note: p.note ?? null,
      })),
      cash_movements: movements.map((m) => ({
        id: m.id,
        date: when(m.createdAt),
        type: m.type,
        description: m.description,
        amount: Number(m.amount),
        currency: m.currency,
        account: m.paymentMethodName,
        is_guarantee: m.isGuarantee,
        guarantee_status: m.isGuarantee && m.type === "income" ? (m.guaranteeResolvedAt ? "resolved" : "active") : null,
        created_by: m.createdByName ?? "Importado",
      })),
      team_notes: rental.teamNotes.map((n) => ({ text: n.text, by: n.createdByName, at: when(n.createdAt) })),
    };
  },
});

export const READ_TOOLS: ReadTool[] = [
  listRentals,
  getRental,
  listCashMovements,
  getAccountBalances,
  listAccounts,
  listGuarantees,
];

export function findReadTool(name: string): ReadTool | undefined {
  return READ_TOOLS.find((t) => t.name === name);
}

/** JSON Schema del input (para `tools/list` de MCP y el índice REST). */
export function toolInputJsonSchema(tool: ReadTool): Record<string, unknown> {
  const schema = z.toJSONSchema(tool.input, { io: "input" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export type ToolRunResult = { ok: true; data: unknown } | { ok: false; error: string };

/** Valida los argumentos y corre la herramienta. Un error de uso vuelve como `{ ok: false }`. */
export async function runReadTool(tool: ReadTool, rawArgs: unknown, actor: ApiActor): Promise<ToolRunResult> {
  const parsed = tool.input.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(argumentos)"}: ${i.message}`);
    return { ok: false, error: `Argumentos inválidos — ${issues.join("; ")}` };
  }
  try {
    return { ok: true, data: await (tool.run as (a: unknown, actor: ApiActor) => Promise<unknown>)(parsed.data, actor) };
  } catch (e) {
    if (e instanceof ToolInputError) return { ok: false, error: e.message };
    throw e;
  }
}
