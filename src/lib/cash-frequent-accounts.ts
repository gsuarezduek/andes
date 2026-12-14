import "server-only";
import { prisma } from "@/lib/prisma";

const WINDOW_DAYS = 90;
const MAX_ACCOUNTS = 4;

export type FrequentAccounts = { income: string[]; expense: string[] };

/**
 * Cuentas más usadas en los últimos 90 días, por tipo (v213): son los chips
 * de un toque del alta de un movimiento en Caja. Sin las comisiones
 * automáticas (inflarían la cuenta de comisiones en egresos) y solo entre
 * las que quien carga puede elegir (`allowedIds`: ya sin «Solo Finanzas»
 * ni Bitcoin según corresponda).
 */
export async function getFrequentAccountIds(allowedIds: string[]): Promise<FrequentAccounts> {
  if (allowedIds.length === 0) return { income: [], expense: [] };
  const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.cashMovement.groupBy({
    by: ["type", "paymentMethodId"],
    where: {
      createdAt: { gte: since },
      commissionSourceId: null,
      paymentMethodId: { in: allowedIds },
    },
    _count: { _all: true },
  });
  const top = (type: "income" | "expense") =>
    rows
      .filter((r) => r.type === type && r.paymentMethodId)
      .sort((a, b) => b._count._all - a._count._all)
      .slice(0, MAX_ACCOUNTS)
      .map((r) => r.paymentMethodId!);
  return { income: top("income"), expense: top("expense") };
}
