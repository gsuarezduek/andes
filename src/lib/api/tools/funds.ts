import "server-only";
import { z } from "zod";
import type { FundMovement } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { expandAccountIds } from "@/lib/cash-movement-filter";
import { emptyCurrencyTotals } from "@/lib/currency";
import { MOVEMENT_DATE_MAX_DAYS_BACK } from "@/lib/cash-movement-date";
import { FundYieldError, createFundYield, deleteFundMovementRecord, getYieldAccount } from "@/lib/fund-yield";
import { agentDeleteBlocker, AGENT_DELETE_WINDOW_HOURS } from "@/lib/api/agent-delete";
import { API_SCOPES } from "@/lib/api/token-format";
import { appUrl, assertRange, dayKey, dayRangeUtc, defineTool, ToolInputError, totalsView, when } from "@/lib/api/tool-kit";

/**
 * Rendimientos de fondos de inversión para agentes (v190): listar (lectura) y
 * cargar/borrar (alcance `cash:write`, el mismo de create_cash_movement). Son
 * `FundMovement` `yield`, igual que «Cargar saldo real» en Caja → Saldos (o
 * «Cargar rendimiento» en una cuenta que rinde sobre el saldo, v191):
 * suman al saldo y al Neto de Reportes como rendimiento, nunca como ingreso,
 * y nunca generan comisión.
 */

type YieldRow = FundMovement & { paymentMethod: { name: string } };

function yieldView(y: YieldRow) {
  return {
    id: y.id,
    date: when(y.createdAt),
    // Cuándo se cargó de verdad, si se cargó con una fecha anterior.
    recorded_at: when(y.recordedAt),
    account: { id: y.paymentMethodId, name: y.paymentMethod.name },
    // Con signo: negativo = pérdida del fondo.
    amount: Number(y.amount),
    currency: y.currency,
    description: y.note,
    // Solo si se cargó con «Cargar saldo real»: el saldo real que se informó.
    reported_balance: y.reportedBalance == null ? null : Number(y.reportedBalance),
    created_by: y.createdByName,
    created_via_agent: y.apiTokenName,
    deleted: y.deletedAt ? { at: when(y.deletedAt), by: y.deletedByName, reason: y.deleteNote } : null,
  };
}

const withAccount = { paymentMethod: { select: { name: true } } } as const;

const listFundYields = defineTool({
  name: "list_fund_yields",
  title: "Rendimientos (fondos y cuentas que rinden)",
  description:
    "Rendimientos entre dos fechas: los de fondos de inversión («Cargar saldo real» en Caja → Saldos), los de cuentas que rinden sobre el saldo («Cargar rendimiento», yields_on_balance en get_account_balances) y los que cargan los agentes, con fecha, cuenta y monto (negativo = pérdida). No son ingresos de Caja: no aparecen en list_cash_movements, pero suman al saldo de la cuenta (get_account_balances) y al Neto de Reportes. Devuelve el total por moneda (pesos y dólares nunca se suman) y la lista, del más nuevo al más viejo.",
  input: z.object({
    from: dayKey("Desde"),
    to: dayKey("Hasta"),
    account_ids: z.array(z.string()).optional().describe("Filtrar por cuentas (ids de list_accounts)"),
    only_this_agent: z.boolean().default(false).describe("Solo los que cargó este mismo token"),
    include_deleted: z.boolean().default(false).describe("Incluir los eliminados (no cuentan en el total)"),
  }),
  async run(args, actor) {
    assertRange(args.from, args.to);
    const { start, end } = dayRangeUtc(args.from, args.to);
    const [hidden, methods] = await Promise.all([
      financeOnlyAccountIds(actor.canSeeFinanceOnly),
      args.account_ids?.length ? prisma.paymentMethod.findMany({ select: { id: true, parentId: true } }) : Promise.resolve([]),
    ]);
    const accountIds = expandAccountIds(args.account_ids ?? [], methods).filter((id) => !hidden.includes(id));
    if (args.account_ids?.length && accountIds.length === 0) throw new ToolInputError("Ninguna de esas cuentas está disponible.");
    const rows = await prisma.fundMovement.findMany({
      where: {
        type: "yield",
        createdAt: { gte: start, lt: end },
        ...(args.include_deleted ? {} : { deletedAt: null }),
        ...(args.only_this_agent ? { apiTokenId: actor.tokenId } : {}),
        paymentMethodId: accountIds.length ? { in: accountIds } : hidden.length ? { notIn: hidden } : undefined,
      },
      include: withAccount,
      orderBy: { createdAt: "desc" },
    });
    const total = emptyCurrencyTotals();
    for (const r of rows) if (!r.deletedAt) total[r.currency] += Number(r.amount);
    return {
      from: args.from,
      to: args.to,
      total: totalsView({ ars: Math.round(total.ars * 100) / 100, usd: Math.round(total.usd * 100) / 100 }),
      count: rows.filter((r) => !r.deletedAt).length,
      yields: rows.map(yieldView),
    };
  },
});

const createFundYieldTool = defineTool({
  name: "create_fund_yield",
  title: "Cargar un rendimiento de fondos",
  scope: API_SCOPES.cashWrite,
  description: `Carga un rendimiento en una cuenta propia, igual que «Cargar rendimiento» (o «Cargar saldo real» de un fondo) en Caja → Saldos, con el monto del rendimiento directo (negativo = pérdida). Suma al saldo de la cuenta y al Neto de Reportes como rendimiento, no como ingreso: no aparece en Movimientos ni genera comisión automática ni facturación. La cuenta tiene que tener fondos de inversión (in_investment_funds no nulo en get_account_balances) o rendir sobre el saldo (yields_on_balance: true, ej. Mercado Pago). date: el día del rendimiento (hasta ${MOVEMENT_DATE_MAX_DAYS_BACK} días atrás, nunca futuro). Mandá siempre un request_key único por rendimiento: si reintentás con la misma clave, devuelve el ya cargado en vez de duplicarlo. Para deshacer una carga equivocada, delete_fund_yield (solo lo que cargó este token, dentro de ${AGENT_DELETE_WINDOW_HOURS} h). Confirmá con el usuario antes de cargar.`,
  input: z.object({
    account_id: z
      .string()
      .min(1)
      .describe("Cuenta propia con fondos de inversión o que rinde sobre el saldo (id de list_accounts o get_account_balances)"),
    amount: z
      .number()
      .min(-1_000_000_000)
      .max(1_000_000_000)
      .refine((n) => Math.round(n * 100) !== 0, "El rendimiento no puede ser cero")
      .describe("Monto del rendimiento, con signo (negativo = pérdida). Se redondea a centavos."),
    currency: z.enum(["ars", "usd"]).default("ars"),
    date: dayKey("Día del rendimiento"),
    description: z.string().trim().max(500).optional().describe("Detalle opcional (ej. «Rendimiento MP noviembre»)"),
    request_key: z.string().trim().min(1).max(100).describe("Clave única del pedido, para no duplicar al reintentar"),
  }),
  async run(args, actor) {
    let result;
    try {
      await getYieldAccount(args.account_id, { canSeeFinanceOnly: actor.canSeeFinanceOnly, strict: true });
      result = await createFundYield(
        {
          paymentMethodId: args.account_id,
          amount: args.amount,
          currency: args.currency,
          note: args.description,
          dateKey: args.date,
        },
        { name: actor.userName, apiToken: { id: actor.tokenId, name: actor.tokenName, requestKey: args.request_key } },
      );
    } catch (e) {
      if (e instanceof FundYieldError) throw new ToolInputError(e.message);
      throw e;
    }
    const row = await prisma.fundMovement.findUniqueOrThrow({ where: { id: result.id }, include: withAccount });
    return {
      // false = ya estaba cargado con ese request_key: no se cargó de nuevo.
      created: !result.duplicate,
      yield: yieldView(row),
      url: appUrl(`/caja/saldos/${row.paymentMethodId}`),
    };
  },
});

const deleteFundYield = defineTool({
  name: "delete_fund_yield",
  title: "Borrar un rendimiento que cargó este agente",
  scope: API_SCOPES.cashWrite,
  destructive: true,
  description: `Borra un rendimiento que cargó este mismo token con create_fund_yield (de un fondo o de una cuenta que rinde sobre el saldo), igual que «Eliminar» en el historial de rendimientos de la cuenta: deja de contar en el saldo de la cuenta y en Reportes, y queda en el historial con el motivo. Solo dentro de las ${AGENT_DELETE_WINDOW_HOURS} h desde que se cargó. Lo cargado por personas o por otro token no se puede borrar desde acá. Confirmá con el usuario antes de borrar.`,
  input: z.object({
    id: z.string().min(1).describe("Id del rendimiento (lo devolvió create_fund_yield, o list_fund_yields con only_this_agent)"),
    reason: z.string().trim().min(1).max(300).describe("Motivo, queda en el historial"),
  }),
  async run(args, actor) {
    const existing = await prisma.fundMovement.findUnique({ where: { id: args.id }, include: withAccount });
    if (!existing || existing.type !== "yield") throw new ToolInputError("No hay ningún rendimiento con ese id que hayas cargado vos.");
    // Un rendimiento no se edita: no hay ediciones de personas que lo frenen.
    const blocker = agentDeleteBlocker(
      {
        apiTokenId: existing.apiTokenId,
        deletedAt: existing.deletedAt,
        loadedAt: existing.recordedAt ?? existing.createdAt,
        humanEdits: 0,
      },
      actor.tokenId,
    );
    if (blocker) throw new ToolInputError(blocker);

    await deleteFundMovementRecord(existing.id, args.reason, `${actor.userName} · vía agente «${actor.tokenName}»`);
    const after = await prisma.fundMovement.findUniqueOrThrow({ where: { id: existing.id }, include: withAccount });
    return { deleted: true, yield: yieldView(after) };
  },
});

export const FUND_READ_TOOLS = [listFundYields];
export const FUND_WRITE_TOOLS = [createFundYieldTool, deleteFundYield];
