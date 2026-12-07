import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** Ajustes de arqueo/conciliación vigentes (ver `CashCount`, v157): aplicados y no anulados. */
export const ACTIVE_ADJUSTMENT = {
  adjustedAt: { not: null },
  adjustmentVoidedAt: null,
} satisfies Prisma.CashCountWhereInput;

export type AdjustmentEvent = { paymentMethodId: string; date: Date; ars: number; usd: number };

/**
 * Ajustes vigentes de estas cuentas, con la fecha del arqueo (desde ahí
 * cambia el saldo). Va aparte de `cash-count-queries.ts` porque lo usa
 * `cash.ts` para los saldos y aquel módulo importa de `cash.ts`.
 */
export async function getAdjustmentEvents(accountIds: string[], until?: Date): Promise<AdjustmentEvent[]> {
  if (accountIds.length === 0) return [];
  const rows = await prisma.cashCount.findMany({
    where: {
      ...ACTIVE_ADJUSTMENT,
      paymentMethodId: { in: accountIds },
      ...(until ? { createdAt: { lte: until } } : {}),
    },
    select: { paymentMethodId: true, createdAt: true, adjustmentArs: true, adjustmentUsd: true },
  });
  return rows.map((r) => ({
    paymentMethodId: r.paymentMethodId!,
    date: r.createdAt,
    ars: Number(r.adjustmentArs),
    usd: Number(r.adjustmentUsd),
  }));
}
