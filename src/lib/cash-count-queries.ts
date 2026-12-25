import "server-only";
import type { CashCountSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { getOwnAccountBalances } from "@/lib/cash";
import type { CurrencyTotals } from "@/lib/currency";
import { cashCountStatus, type CashCountStatus } from "@/lib/cash-count";
import { ACTIVE_ADJUSTMENT } from "@/lib/cash-count-adjustments";

/** Un arqueo/conciliación ya guardado (ver `CashCount`), con los montos como number. */
export type CashCountItem = {
  id: string;
  createdAt: Date;
  source: CashCountSource;
  countedByName: string;
  matches: boolean;
  expected: CurrencyTotals;
  counted: CurrencyTotals;
  note: string | null;
  reviewedAt: Date | null;
  reviewedByName: string | null;
  reviewNote: string | null;
  accountId: string | null;
  accountName: string | null;
  /** Lo que se sumó al saldo (contado − esperado); 0/0 si no se ajustó. */
  adjustment: CurrencyTotals;
  adjustedAt: Date | null;
  adjustedByName: string | null;
  adjustmentVoidedAt: Date | null;
  adjustmentVoidedByName: string | null;
};

type CashCountRow = Awaited<ReturnType<typeof prisma.cashCount.findFirstOrThrow>>;

function toItem(r: CashCountRow): CashCountItem {
  return {
    id: r.id,
    createdAt: r.createdAt,
    source: r.source,
    countedByName: r.countedByName,
    matches: r.matches,
    expected: { ars: Number(r.expectedArs), usd: Number(r.expectedUsd) },
    counted: { ars: Number(r.countedArs), usd: Number(r.countedUsd) },
    note: r.note,
    reviewedAt: r.reviewedAt,
    reviewedByName: r.reviewedByName,
    reviewNote: r.reviewNote,
    accountId: r.paymentMethodId,
    accountName: r.accountName,
    adjustment: { ars: Number(r.adjustmentArs), usd: Number(r.adjustmentUsd) },
    adjustedAt: r.adjustedAt,
    adjustedByName: r.adjustedByName,
    adjustmentVoidedAt: r.adjustmentVoidedAt,
    adjustmentVoidedByName: r.adjustmentVoidedByName,
  };
}

/**
 * Cuenta principal de efectivo a la que va el arqueo del Home: la de la
 * primera cuenta `isCash` activa (su principal, si es una subcuenta — los
 * saldos y las páginas de Saldos son por cuenta principal). null si no hay
 * ninguna visible: el Home no muestra la tarjeta.
 */
export async function getCashPrincipal(canSeeFinanceOnly: boolean): Promise<{ id: string; name: string } | null> {
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  const account = await prisma.paymentMethod.findFirst({
    where: { isCash: true, active: true, ...(hidden.length ? { id: { notIn: hidden } } : {}) },
    orderBy: { ordering: "asc" },
    select: { id: true, name: true, parent: { select: { id: true, name: true } } },
  });
  if (!account) return null;
  return account.parent ?? { id: account.id, name: account.name };
}

/** Cuentas principales que son de efectivo (ellas o alguna subcuenta). */
async function cashPrincipalIds(): Promise<string[]> {
  const rows = await prisma.paymentMethod.findMany({
    where: { isCash: true, active: true },
    select: { id: true, parentId: true },
  });
  return [...new Set(rows.map((m) => m.parentId ?? m.id))];
}

/**
 * Último arqueo del efectivo, para la tarjeta del Home: los del Home y los
 * que un admin hizo desde la página de la cuenta de efectivo.
 */
export async function getLastCashCount(): Promise<CashCountItem | null> {
  const ids = await cashPrincipalIds();
  const row = await prisma.cashCount.findFirst({
    where: { OR: [{ source: "home" }, { paymentMethodId: { in: ids } }] },
    orderBy: { createdAt: "desc" },
  });
  return row ? toItem(row) : null;
}

/** Arqueos con diferencia que ningún admin revisó todavía (alerta del Home). */
export async function getUnreviewedCashCountIssues(): Promise<CashCountItem[]> {
  const rows = await prisma.cashCount.findMany({
    where: { matches: false, reviewedAt: null },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toItem);
}

/**
 * Historial de arqueos/conciliaciones de una cuenta (la principal y sus
 * subcuentas), del más nuevo al más viejo. En la cuenta de efectivo suma los
 * del Home anteriores a v157, que no tienen cuenta guardada.
 */
export async function getAccountCashCounts(
  accountIds: string[],
  { includeLegacyHome }: { includeLegacyHome: boolean },
): Promise<CashCountItem[]> {
  const rows = await prisma.cashCount.findMany({
    where: {
      OR: [
        { paymentMethodId: { in: accountIds } },
        ...(includeLegacyHome ? [{ paymentMethodId: null, source: "home" as const }] : []),
      ],
    },
    // Todos, sin tope: el resumen del historial filtra por período en el
    // cliente y el historial mensual pone una línea por cada ajuste (v183).
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toItem);
}

/** Resultado del último control de una cuenta, para su tarjeta en Saldos. */
export type LastAccountCheck = {
  createdAt: Date;
  status: CashCountStatus;
};

/**
 * Último arqueo/conciliación de cada cuenta principal. Los del Home sin
 * cuenta (anteriores a v157) cuentan para la cuenta de efectivo.
 */
export async function getLastChecksByAccount(): Promise<Record<string, LastAccountCheck>> {
  const [rows, cashPrincipal] = await Promise.all([
    prisma.cashCount.findMany({
      distinct: ["paymentMethodId"],
      orderBy: { createdAt: "desc" },
      select: { paymentMethodId: true, createdAt: true, matches: true, reviewedAt: true, adjustedAt: true, adjustmentVoidedAt: true },
    }),
    getCashPrincipal(true),
  ]);
  const result: Record<string, LastAccountCheck> = {};
  for (const r of rows) {
    const accountId = r.paymentMethodId ?? cashPrincipal?.id;
    if (!accountId) continue;
    const status = cashCountStatus(r);
    const prev = result[accountId];
    if (!prev || prev.createdAt < r.createdAt) result[accountId] = { createdAt: r.createdAt, status };
  }
  return result;
}

/**
 * Saldo que se arquea desde el Home, en pesos (los dólares no se arquean ahí,
 * pedido del dueño): el mismo que muestra la tarjeta de la cuenta de efectivo
 * en Caja → Saldos (`getOwnAccountBalances`: ajuste manual y ajustes de
 * arqueo incluidos), sumando las cuentas principales que son de efectivo (o
 * tienen una subcuenta `isCash`) — normalmente una sola, "Efectivo". Antes
 * de v128 era la "Billetera" de la Caja fuerte, que se sacó en v183.
 */
export async function getCashCountBalanceArs(canSeeFinanceOnly: boolean): Promise<number> {
  const [accounts, ids] = await Promise.all([getOwnAccountBalances(canSeeFinanceOnly), cashPrincipalIds()]);
  const set = new Set(ids);
  return accounts.filter((a) => set.has(a.id)).reduce((sum, a) => sum + a.balance.ars, 0);
}

/** Página de Saldos de la cuenta de efectivo, en la sección del historial de arqueos. */
export async function getCashAccountHref(canSeeFinanceOnly: boolean): Promise<string | null> {
  const principal = await getCashPrincipal(canSeeFinanceOnly);
  return principal ? `/caja/saldos/${principal.id}#arqueos` : null;
}

/** Un arqueo/conciliación con ajuste vigente, para el detalle de Reportes. */
export type ReportAdjustmentItem = {
  id: string;
  createdAt: Date;
  /** Cuenta principal; los del Home anteriores a v157 (sin cuenta) van a la de efectivo. */
  accountId: string | null;
  accountName: string;
  countedByName: string;
  adjustedByName: string | null;
  adjustment: CurrencyTotals;
  note: string | null;
  reviewNote: string | null;
};

/**
 * Los arqueos/conciliaciones con ajuste vigente de un período: el detalle de
 * las tarjetas «Pérdidas/Sobrantes por arqueo» de Reportes. Mismo filtro que
 * `getReports` (`ACTIVE_ADJUSTMENT`, `createdAt` en el período y sin las
 * cuentas "Solo Finanzas" que quien mira no ve), así la suma coincide.
 * Del más nuevo al más viejo.
 */
export async function getReportAdjustments(
  range: { start: Date; end: Date },
  canSeeFinanceOnly: boolean,
): Promise<ReportAdjustmentItem[]> {
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  const [rows, cashPrincipal] = await Promise.all([
    prisma.cashCount.findMany({
      where: {
        ...ACTIVE_ADJUSTMENT,
        createdAt: { gte: range.start, lt: range.end },
        // `OR null`: un `notIn` solo descartaría también los de una cuenta ya borrada.
        ...(hidden.length ? { OR: [{ paymentMethodId: null }, { paymentMethodId: { notIn: hidden } }] } : {}),
      },
      orderBy: { createdAt: "desc" },
    }),
    getCashPrincipal(canSeeFinanceOnly),
  ]);
  return rows
    .map((r) => {
      const item = toItem(r);
      const legacyHome = r.paymentMethodId == null && r.source === "home";
      return {
        id: item.id,
        createdAt: item.createdAt,
        accountId: item.accountId ?? (legacyHome ? (cashPrincipal?.id ?? null) : null),
        accountName: item.accountName ?? (legacyHome ? cashPrincipal?.name : null) ?? "Cuenta borrada",
        countedByName: item.countedByName,
        adjustedByName: item.adjustedByName,
        adjustment: item.adjustment,
        note: item.note,
        reviewNote: item.reviewNote,
      };
    })
    .filter((r) => r.adjustment.ars !== 0 || r.adjustment.usd !== 0);
}
