import "server-only";
import { prisma } from "@/lib/prisma";
import { monthRangeUtc } from "@/lib/cash-period";
import { APP_TIME_ZONE } from "@/lib/datetime";
import type { LlmTokenCounts } from "@/lib/llm-usage/pricing";

export type LlmUsageTotals = LlmTokenCounts & {
  /** Usos (respuestas del bot, lecturas, pedidos): una fila cada uno. */
  uses: number;
  costUsd: number;
  /** Algún uso con un modelo sin precio en la tabla: el costo se queda corto. */
  hasUnpriced: boolean;
};

export type LlmUsageMonth = LlmUsageTotals & { month: string };
export type LlmUsageGroup = LlmUsageTotals & { key: string };

export type LlmUsageMonthDetail = {
  totals: LlmUsageTotals;
  byFeature: LlmUsageGroup[];
  byModel: LlmUsageGroup[];
};

type SumRow = {
  calls: number | null;
  inputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
};

function toTotals(sum: SumRow, uses: number, unpriced: number): LlmUsageTotals {
  return {
    uses,
    calls: sum.calls ?? 0,
    inputTokens: sum.inputTokens ?? 0,
    cacheReadTokens: sum.cacheReadTokens ?? 0,
    cacheWriteTokens: sum.cacheWriteTokens ?? 0,
    outputTokens: sum.outputTokens ?? 0,
    costUsd: sum.costUsd ?? 0,
    hasUnpriced: unpriced > 0,
  };
}

const SUM = { calls: true, inputTokens: true, cacheReadTokens: true, cacheWriteTokens: true, outputTokens: true, costUsd: true } as const;

/** Detalle de un mes ("YYYY-MM", hora Mendoza): total, por uso de la IA y por modelo. */
export async function getLlmUsageMonthDetail(month: string): Promise<LlmUsageMonthDetail> {
  const { start, end } = monthRangeUtc(month);
  const where = { createdAt: { gte: start, lt: end } };
  const [total, unpriced, byFeature, byModel, unpricedByFeature, unpricedByModel] = await Promise.all([
    prisma.llmUsage.aggregate({ where, _sum: SUM, _count: { _all: true } }),
    prisma.llmUsage.count({ where: { ...where, costUsd: null } }),
    prisma.llmUsage.groupBy({ by: ["feature"], where, _sum: SUM, _count: { _all: true } }),
    prisma.llmUsage.groupBy({ by: ["model"], where, _sum: SUM, _count: { _all: true } }),
    prisma.llmUsage.groupBy({ by: ["feature"], where: { ...where, costUsd: null }, _count: { _all: true } }),
    prisma.llmUsage.groupBy({ by: ["model"], where: { ...where, costUsd: null }, _count: { _all: true } }),
  ]);
  const unpricedFeature = new Map(unpricedByFeature.map((g) => [g.feature, g._count._all]));
  const unpricedModel = new Map(unpricedByModel.map((g) => [g.model, g._count._all]));
  const byCost = (a: LlmUsageGroup, b: LlmUsageGroup) => b.costUsd - a.costUsd || b.uses - a.uses;
  return {
    totals: toTotals(total._sum, total._count._all, unpriced),
    byFeature: byFeature
      .map((g) => ({ key: g.feature, ...toTotals(g._sum, g._count._all, unpricedFeature.get(g.feature) ?? 0) }))
      .sort(byCost),
    byModel: byModel
      .map((g) => ({ key: g.model, ...toTotals(g._sum, g._count._all, unpricedModel.get(g.model) ?? 0) }))
      .sort(byCost),
  };
}

type MonthRow = {
  month: string;
  uses: bigint;
  calls: bigint | null;
  input_tokens: bigint | null;
  cache_read_tokens: bigint | null;
  cache_write_tokens: bigint | null;
  output_tokens: bigint | null;
  cost_usd: number | null;
  unpriced: bigint;
};

/** Historial por mes (hora Mendoza), del más nuevo al más viejo. */
export async function getLlmUsageHistory(limit = 24): Promise<LlmUsageMonth[]> {
  const rows = await prisma.$queryRaw<MonthRow[]>`
    SELECT to_char(created_at AT TIME ZONE 'UTC' AT TIME ZONE ${APP_TIME_ZONE}, 'YYYY-MM') AS month,
           COUNT(*) AS uses,
           SUM(calls) AS calls,
           SUM(input_tokens) AS input_tokens,
           SUM(cache_read_tokens) AS cache_read_tokens,
           SUM(cache_write_tokens) AS cache_write_tokens,
           SUM(output_tokens) AS output_tokens,
           SUM(cost_usd) AS cost_usd,
           COUNT(*) FILTER (WHERE cost_usd IS NULL) AS unpriced
    FROM llm_usage
    GROUP BY 1
    ORDER BY 1 DESC
    LIMIT ${limit}`;
  return rows.map((r) => ({
    month: r.month,
    ...toTotals(
      {
        calls: Number(r.calls ?? 0),
        inputTokens: Number(r.input_tokens ?? 0),
        cacheReadTokens: Number(r.cache_read_tokens ?? 0),
        cacheWriteTokens: Number(r.cache_write_tokens ?? 0),
        outputTokens: Number(r.output_tokens ?? 0),
        costUsd: r.cost_usd,
      },
      Number(r.uses),
      Number(r.unpriced),
    ),
  }));
}

/** Fecha del primer registro: antes de eso la app no guardaba el consumo. */
export async function getLlmUsageSince(): Promise<Date | null> {
  const first = await prisma.llmUsage.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return first?.createdAt ?? null;
}
