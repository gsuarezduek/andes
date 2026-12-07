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
 * Todo lo que cambia el saldo de estas cuentas sin ser un movimiento de Caja
 * ni un traspaso, con su fecha (desde ahí cambia el saldo):
 * - los ajustes vigentes de arqueo/conciliación (v157), y
 * - los rendimientos de fondos de inversión (`FundMovement` `yield`, v159),
 *   que suman (o restan) al fondo y también al saldo de la cuenta.
 * Va aparte de `cash-count-queries.ts` porque lo usa `cash.ts` para los
 * saldos y aquel módulo importa de `cash.ts`.
 */
export async function getAdjustmentEvents(accountIds: string[], until?: Date): Promise<AdjustmentEvent[]> {
  if (accountIds.length === 0) return [];
  const [counts, yields] = await Promise.all([
    prisma.cashCount.findMany({
      where: {
        ...ACTIVE_ADJUSTMENT,
        paymentMethodId: { in: accountIds },
        ...(until ? { createdAt: { lte: until } } : {}),
      },
      select: { paymentMethodId: true, createdAt: true, adjustmentArs: true, adjustmentUsd: true },
    }),
    prisma.fundMovement.findMany({
      where: {
        type: "yield",
        deletedAt: null,
        paymentMethodId: { in: accountIds },
        ...(until ? { createdAt: { lte: until } } : {}),
      },
      select: { paymentMethodId: true, createdAt: true, amount: true, currency: true },
    }),
  ]);
  return [
    ...counts.map((r) => ({
      paymentMethodId: r.paymentMethodId!,
      date: r.createdAt,
      ars: Number(r.adjustmentArs),
      usd: Number(r.adjustmentUsd),
    })),
    ...yields.map((y) => ({
      paymentMethodId: y.paymentMethodId,
      date: y.createdAt,
      ars: y.currency === "ars" ? Number(y.amount) : 0,
      usd: y.currency === "usd" ? Number(y.amount) : 0,
    })),
  ];
}
