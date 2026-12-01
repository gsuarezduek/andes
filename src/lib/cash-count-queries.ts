import "server-only";
import { prisma } from "@/lib/prisma";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { getOwnAccountBalances } from "@/lib/cash";
import { emptyCurrencyTotals, type CurrencyTotals } from "@/lib/currency";

/** Un arqueo de efectivo ya guardado (ver `CashCount`), con los montos como number. */
export type CashCountItem = {
  id: string;
  createdAt: Date;
  countedByName: string;
  matches: boolean;
  expected: CurrencyTotals;
  counted: CurrencyTotals;
  note: string | null;
  reviewedAt: Date | null;
  reviewedByName: string | null;
  reviewNote: string | null;
};

type CashCountRow = Awaited<ReturnType<typeof prisma.cashCount.findFirstOrThrow>>;

function toItem(r: CashCountRow): CashCountItem {
  return {
    id: r.id,
    createdAt: r.createdAt,
    countedByName: r.countedByName,
    matches: r.matches,
    expected: { ars: Number(r.expectedArs), usd: Number(r.expectedUsd) },
    counted: { ars: Number(r.countedArs), usd: Number(r.countedUsd) },
    note: r.note,
    reviewedAt: r.reviewedAt,
    reviewedByName: r.reviewedByName,
    reviewNote: r.reviewNote,
  };
}

/** Último arqueo (cualquier resultado), para la tarjeta del Home. */
export async function getLastCashCount(): Promise<CashCountItem | null> {
  const row = await prisma.cashCount.findFirst({ orderBy: { createdAt: "desc" } });
  return row ? toItem(row) : null;
}

/** Arqueos con diferencia que ningún admin marcó como revisados (alerta del Home). */
export async function getUnreviewedCashCountIssues(): Promise<CashCountItem[]> {
  const rows = await prisma.cashCount.findMany({
    where: { matches: false, reviewedAt: null },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toItem);
}

/** Historial de arqueos, del más nuevo al más viejo. */
export async function getCashCounts(limit = 100): Promise<CashCountItem[]> {
  const rows = await prisma.cashCount.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return rows.map(toItem);
}

/**
 * Página de Saldos donde vive el historial de arqueos: la de la primera
 * cuenta de efectivo (su cuenta principal, si es una subcuenta — las páginas
 * de Saldos son por cuenta principal). null si no hay ninguna visible: sin
 * cuenta de efectivo la Billetera no tiene de dónde salir y el Home no
 * muestra la tarjeta.
 */
export async function getCashAccountHref(canSeeFinanceOnly: boolean): Promise<string | null> {
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  const account = await prisma.paymentMethod.findFirst({
    where: { isCash: true, active: true, ...(hidden.length ? { id: { notIn: hidden } } : {}) },
    orderBy: { ordering: "asc" },
    select: { id: true, parentId: true },
  });
  return account ? `/caja/saldos/${account.parentId ?? account.id}#arqueos` : null;
}

/**
 * Saldo que se arquea: el mismo que muestra la tarjeta de la cuenta de
 * efectivo en Caja → Saldos (`getOwnAccountBalances`, ajuste manual incluido),
 * sumando las cuentas principales que son de efectivo (o tienen una
 * subcuenta `isCash`) — normalmente una sola, "Efectivo". A propósito NO es
 * la "Billetera" (`getWalletBalance`): esa no suma el ajuste manual y resta
 * los movimientos viejos de la Caja fuerte, así que no coincidía con lo que
 * el dueño ve en Saldos (v128).
 */
export async function getCashCountBalance(canSeeFinanceOnly: boolean): Promise<CurrencyTotals> {
  const [accounts, cashMethods] = await Promise.all([
    getOwnAccountBalances(canSeeFinanceOnly),
    prisma.paymentMethod.findMany({ where: { isCash: true, active: true }, select: { id: true, parentId: true } }),
  ]);
  const cashPrincipalIds = new Set(cashMethods.map((m) => m.parentId ?? m.id));
  const total = emptyCurrencyTotals();
  for (const a of accounts) {
    if (!cashPrincipalIds.has(a.id)) continue;
    total.ars += a.balance.ars;
    total.usd += a.balance.usd;
  }
  return total;
}
