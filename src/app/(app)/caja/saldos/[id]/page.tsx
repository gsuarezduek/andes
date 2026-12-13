import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdmin, getSessionUser } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import { getCommissionCategoryIds, getExpenseCategoryOptions } from "@/lib/commissions-sync";
import { ButtonLink } from "@/components/ui/button";
import {
  getBitcoinAccountBalances,
  getOwnAccountBalances,
  getOwnAccountLedger,
  getOwnAccountBalanceHistory,
  getRentalPickerOptions,
  getRoomBookingPickerOptions,
} from "@/lib/cash";
import { getSafeBalance } from "@/lib/safe";
import { getCurrentUsdRate } from "@/lib/usd-rate-queries";
import { toCashFormMethod } from "@/lib/cash-form-methods";
import { getBtcPrice } from "@/lib/btc-price";
import { TransferLauncher } from "@/components/cash/transfer-launcher";
import { netContributedText } from "@/components/cash/bitcoin-account-card";
import { buildTransferOptions } from "@/lib/account-transfers";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { AccountQuickActions } from "@/components/cash/account-quick-actions";
import { FinanceOnlyBadge } from "@/components/cash/finance-only-badge";
import { CurrencyTotalsDisplay } from "@/components/cash/currency-totals-display";
import { PendingChecksLines } from "@/components/cash/account-card";
import Link from "next/link";
import { formatBtc, formatMoney } from "@/lib/contract";
import { CURRENCIES, subtractCurrencyTotals } from "@/lib/currency";
import { SectionTitle } from "@/components/ui/section-title";
import { TransferList } from "@/components/cash/transfer-list";
import { getAccountTransfers } from "@/lib/account-transfers-queries";
import { AccountActivityTabs } from "@/components/cash/account-activity-tabs";
import { buildAccountLedgerEntries } from "@/lib/account-ledger";
import { CajaSectionNav } from "@/components/cash/caja-section-nav";
import { FundsSection } from "@/components/cash/funds-section";
import { BalanceYieldsSection } from "@/components/cash/balance-yields-section";
import { getFundMovements } from "@/lib/investment-funds-queries";
import { fundBalance } from "@/lib/investment-funds";
import { BalanceHistoryChart } from "@/components/cash/balance-history-chart";
import { getAccountCashCounts } from "@/lib/cash-count-queries";
import { AccountReconcileCard } from "@/components/cash/account-reconcile-card";
import { cashCountStatus, shortCountWhen } from "@/lib/cash-count";
import {
  BALANCE_HISTORY_PERIOD_OPTIONS,
  type BalanceHistoryGranularity,
  type BalanceHistoryPeriod,
  type BalancePoint,
  parseBalanceHistoryPeriod,
  parseBalanceHistoryGranularity,
  resolveBalanceHistoryGranularity,
} from "@/lib/balance-history";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const sessionUser = await getSessionUser();
  const canSeeFinanceOnly = sessionUser ? hasFinanceAccess(sessionUser.role, sessionUser.owner) : false;
  const account =
    (await getOwnAccountBalances(canSeeFinanceOnly)).find((a) => a.id === id) ??
    (await getBitcoinAccountBalances(canSeeFinanceOnly)).find((a) => a.id === id);
  return { title: account ? `${account.name} — Caja — Andes` : "Cuenta — Andes" };
}

/**
 * Historial completo de una cuenta propia (Saldos → "Ver movimientos"),
 * partido por mes — reemplaza el viejo expandible inline en la pestaña Caja
 * (ver `AccountCard`): pedido del dueño para no amontonar varias cuentas en
 * una sola pantalla larga. Admin-only, mismo criterio que la pestaña Saldos.
 */
export default async function AccountLedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ period?: string; granularity?: string }>;
}) {
  const user = await requireAdmin();
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);
  const { id } = await params;
  const { period: rawPeriod, granularity: rawGranularity } = await searchParams;
  const period = parseBalanceHistoryPeriod(rawPeriod);
  const granularity = resolveBalanceHistoryGranularity(period, parseBalanceHistoryGranularity(rawGranularity));

  // Una cuenta Bitcoin tiene su propia vista: saldo y gráfico en BTC y
  // traspasos, sin ingresos/egresos.
  const kind = await prisma.paymentMethod.findUnique({ where: { id }, select: { isBitcoin: true } });
  if (kind?.isBitcoin) {
    return <BitcoinAccountView id={id} canSeeFinanceOnly={canSeeFinanceOnly} period={period} granularity={granularity} />;
  }

  const [
    accounts,
    ledger,
    transfers,
    paymentMethods,
    expenseCategories,
    pm,
    balanceHistory,
    rentalOptions,
    roomBookingOptions,
    safeBalance,
    usdRate,
    bitcoinAccounts,
  ] = await Promise.all([
    getOwnAccountBalances(canSeeFinanceOnly),
    getOwnAccountLedger(id),
    financeOnlyAccountIds(canSeeFinanceOnly).then((ids) =>
      // Todos: van mezclados en el historial mensual, que no tiene tope.
      getAccountTransfers({ accountId: id, limit: null, maskAccountIds: ids }),
    ),
    prisma.paymentMethod.findMany({
      // Una cuenta Bitcoin no recibe ingresos ni egresos (solo traspasos en BTC).
      where: { active: true, isBitcoin: false, ...(canSeeFinanceOnly ? {} : { financeOnly: false }) },
      orderBy: { ordering: "asc" },
      select: {
        id: true,
        name: true,
        requiresNote: true,
        ownership: true,
        parentId: true,
        adjustmentPercent: true,
        optionalDiscountPercent: true,
      },
    }).then((methods) => methods.map(toCashFormMethod)),
    getExpenseCategoryOptions(prisma),
    prisma.paymentMethod.findUnique({
      where: { id },
      select: {
        hasInvestmentFunds: true,
        yieldsOnBalance: true,
        commissionPercent: true,
        commissionFixed: true,
        expenseCommissionMode: true,
      },
    }),
    getOwnAccountBalanceHistory(id, period, granularity),
    getRentalPickerOptions(),
    getRoomBookingPickerOptions(),
    getSafeBalance(),
    getCurrentUsdRate(),
    getBitcoinAccountBalances(canSeeFinanceOnly),
  ]);

  const account = accounts.find((a) => a.id === id);
  if (!account) notFound();

  // Los rendimientos van al historial mensual aunque después se apague el
  // flag de fondos: siguen sumando al saldo (ver `getAdjustmentEvents`).
  const allFundMovements = await getFundMovements(id);
  const fundMovements = pm?.hasInvestmentFunds ? allFundMovements : null;
  // Rinde sobre el saldo (v191): solo rendimientos, sin saldo de fondo. Si
  // además tiene fondos, sus rendimientos ya se ven en "Fondos de inversión".
  const balanceYields =
    pm?.yieldsOnBalance && !pm.hasInvestmentFunds ? allFundMovements.filter((m) => m.type === "yield") : null;
  const liquidBalance = account.investedBalance
    ? subtractCurrencyTotals(account.balance, account.investedBalance)
    : null;
  const hasGuaranteeBalance = account.guaranteeBalance.ars !== 0 || account.guaranteeBalance.usd !== 0;

  const perspectiveAccountIds = [account.id, ...account.subaccounts.map((s) => s.id)];
  // Cuenta de efectivo (ella o una subcuenta): se habla de "arqueo" y suma los
  // arqueos del Home anteriores a v157 (no guardaban la cuenta).
  const isCashAccount =
    (await prisma.paymentMethod.count({ where: { isCash: true, id: { in: perspectiveAccountIds } } })) > 0;
  const [cashCounts, commissionCategoryIds] = await Promise.all([
    getAccountCashCounts(perspectiveAccountIds, { includeLegacyHome: isCashAccount }),
    getCommissionCategoryIds(prisma),
  ]);
  // Ingresos/egresos, traspasos, ajustes de arqueo y rendimientos juntos, más
  // reciente primero: la pestaña Balances los filtra por período y los agrupa
  // por mes (ver `AccountBalancesPanel`).
  const ledgerEntries = buildAccountLedgerEntries(ledger, transfers, perspectiveAccountIds, cashCounts, allFundMovements);
  const transferOptions = buildTransferOptions(accounts, safeBalance, bitcoinAccounts);
  const btcPrice = bitcoinAccounts.length > 0 ? await getBtcPrice() : null;
  const lastCount = cashCounts[0] ?? null;
  const now = new Date();
  const reconcileCard = (
    <AccountReconcileCard
      accountId={account.id}
      isCash={isCashAccount}
      balance={account.balance}
      last={
        lastCount
          ? {
              byName: lastCount.countedByName.split(" ")[0],
              when: shortCountWhen(lastCount.createdAt, now),
              at: lastCount.createdAt.toISOString(),
              status: cashCountStatus(lastCount),
            }
          : null
      }
      serverNow={now.getTime()}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <CajaSectionNav active="saldos" />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{account.name}</h1>
            {account.financeOnly && <FinanceOnlyBadge />}
          </div>
          {account.financeOnly && (
            <p className="text-sm text-foreground/60">Solo la ven Finanzas, Socio y el propietario.</p>
          )}
          {account.subaccounts.length > 0 && (
            <p className="text-sm text-foreground/60">Incluye {account.subaccounts.map((s) => s.name).join(", ")}</p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <CurrencyTotalsDisplay totals={account.balance} size="text-xl" />
          {liquidBalance && (
            <p className="mt-0.5 text-xs text-foreground/50">
              En cuenta:{" "}
              {CURRENCIES.filter((c) => c === "ars" || liquidBalance[c] !== 0)
                .map((c) => formatMoney(liquidBalance[c], c))
                .join(" · ")}
            </p>
          )}
          {hasGuaranteeBalance && (
            <p className="mt-0.5 text-xs font-medium text-red-600 dark:text-red-400">
              En garantías:{" "}
              {CURRENCIES.filter((c) => c === "ars" || account.guaranteeBalance[c] !== 0)
                .map((c) => formatMoney(account.guaranteeBalance[c], c))
                .join(" · ")}
            </p>
          )}
          {account.pendingCheckCount > 0 && (
            <Link href={`/caja/cheques?account=${account.id}`} className="mt-1 block hover:opacity-80">
              <PendingChecksLines balance={account.balance} pending={account.pendingChecks} />
            </Link>
          )}
        </div>
      </div>

      <AccountQuickActions
        accountIds={perspectiveAccountIds}
        paymentMethods={paymentMethods}
        rentalOptions={rentalOptions}
        roomBookingOptions={roomBookingOptions}
        expenseCategories={expenseCategories}
        transferAccounts={transferOptions.options}
        transferBalances={transferOptions.balances}
        usdRate={usdRate?.rate ?? null}
        btcUsdPrice={btcPrice?.usd ?? null}
      />

      {balanceYields ? (
        // Rinde sobre el saldo (v191): «Rendimientos» al lado de «Conciliar
        // saldo» en pantallas anchas; en el celular, una debajo de la otra.
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
          {reconcileCard}
          <BalanceYieldsSection paymentMethodId={id} total={fundBalance(balanceYields)} yields={balanceYields} />
        </div>
      ) : (
        reconcileCard
      )}

      <BalanceHistorySection points={balanceHistory} period={period} granularity={granularity} />

      {fundMovements && (
        <FundsSection paymentMethodId={id} balance={fundBalance(fundMovements)} movements={fundMovements} />
      )}

      <AccountActivityTabs
        entries={ledgerEntries}
        cashCounts={cashCounts}
        showYields={!!(pm?.hasInvestmentFunds || pm?.yieldsOnBalance)}
        showCommissions={!!(pm?.commissionPercent || pm?.commissionFixed || (pm && pm.expenseCommissionMode !== "none"))}
        commissionCategoryIds={[...commissionCategoryIds]}
        perspectiveAccountIds={perspectiveAccountIds}
        paymentMethods={paymentMethods}
        expenseCategories={expenseCategories}
        fundMovements={fundMovements}
        isCash={isCashAccount}
        yieldsOnBalance={balanceYields != null}
      />

      <ButtonLink href="/caja" variant="secondary">
        Volver a Caja
      </ButtonLink>
    </div>
  );
}

/**
 * Página de una cuenta Bitcoin (ver `PaymentMethod.isBitcoin`): saldo en BTC,
 * su valor aproximado en dólares con el precio del día, lo aportado neto, y
 * los traspasos (la única forma de moverla: comprar o vender BTC).
 */
async function BitcoinAccountView({
  id,
  canSeeFinanceOnly,
  period,
  granularity,
}: {
  id: string;
  canSeeFinanceOnly: boolean;
  period: BalanceHistoryPeriod;
  granularity: BalanceHistoryGranularity;
}) {
  const [bitcoinAccounts, accounts, safeBalance, usdRate, btcPrice, transfers, balanceHistory] = await Promise.all([
    getBitcoinAccountBalances(canSeeFinanceOnly),
    getOwnAccountBalances(canSeeFinanceOnly),
    getSafeBalance(),
    getCurrentUsdRate(),
    getBtcPrice(),
    financeOnlyAccountIds(canSeeFinanceOnly).then((ids) =>
      getAccountTransfers({ accountId: id, limit: 100, maskAccountIds: ids }),
    ),
    getOwnAccountBalanceHistory(id, period, granularity),
  ]);
  const account = bitcoinAccounts.find((a) => a.id === id);
  if (!account) notFound();

  const transferOptions = buildTransferOptions(accounts, safeBalance, bitcoinAccounts);
  const perspectiveAccountIds = [account.id, ...account.subaccounts.map((s) => s.id)];
  const fixedAccounts = perspectiveAccountIds.flatMap((accountId) =>
    transferOptions.options.filter((a) => a.id === accountId),
  );
  const contributed = netContributedText(account.netContributed);

  return (
    <div className="flex flex-col gap-6">
      <CajaSectionNav active="saldos" />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{account.name}</h1>
            {account.financeOnly && <FinanceOnlyBadge />}
          </div>
          <p className="text-sm text-foreground/60">Cuenta en Bitcoin: no suma al saldo disponible.</p>
          {account.financeOnly && (
            <p className="text-sm text-foreground/60">Solo la ven Finanzas, Socio y el propietario.</p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-bold text-orange-600 dark:text-orange-400">{formatBtc(account.btc)}</p>
          {btcPrice && (
            <p className="mt-0.5 text-xs text-foreground/60">
              ≈ {formatMoney(account.btc * btcPrice.usd, "usd")} hoy
            </p>
          )}
          <p className="mt-0.5 text-xs text-foreground/50">Aportado (neto): {contributed ?? "—"}</p>
        </div>
      </div>

      <TransferLauncher
        accounts={transferOptions.options}
        balances={transferOptions.balances}
        usdRate={usdRate?.rate ?? null}
        btcUsdPrice={btcPrice?.usd ?? null}
        fixedAccounts={fixedAccounts}
        buttonClassName="w-full"
      />
      <p className="-mt-3 text-xs text-foreground/50">
        Comprar: &quot;Entra a esta cuenta&quot;, desde la cuenta con la que pagaste. Vender: &quot;Sale de esta
        cuenta&quot;, hacia la cuenta donde entra la plata. La ganancia o pérdida queda en la diferencia, como en un
        cambio de moneda.
        {btcPrice
          ? ` Precio de referencia: 1 BTC ≈ ${formatMoney(btcPrice.usd, "usd")} (CoinGecko).`
          : " No se pudo obtener el precio del BTC en este momento."}
      </p>

      <BalanceHistorySection
        points={balanceHistory}
        period={period}
        granularity={granularity}
        showFiat={false}
        showBtc
      />

      <div className="flex flex-col gap-2">
        <SectionTitle>Traspasos</SectionTitle>
        <TransferList
          transfers={transfers}
          perspectiveAccountIds={perspectiveAccountIds}
          emptyText="Todavía no hay compras ni ventas."
        />
      </div>

      <ButtonLink href="/caja" variant="secondary">
        Volver a Caja
      </ButtonLink>
    </div>
  );
}

/** "Evolución del saldo" de una cuenta: selector de período/granularidad (por URL) + gráfico. */
function BalanceHistorySection({
  points,
  period,
  granularity,
  showFiat = true,
  showBtc = false,
}: {
  points: BalancePoint[];
  period: BalanceHistoryPeriod;
  granularity: BalanceHistoryGranularity;
  showFiat?: boolean;
  showBtc?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>Evolución del saldo</SectionTitle>
        <form className="flex items-center gap-2">
          <select
            name="period"
            defaultValue={period}
            className="h-9 rounded-lg border border-foreground/15 bg-transparent px-2 text-sm outline-none focus:border-foreground/40"
          >
            {BALANCE_HISTORY_PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            name="granularity"
            defaultValue={granularity}
            disabled={period === "12m"}
            className="h-9 rounded-lg border border-foreground/15 bg-transparent px-2 text-sm outline-none focus:border-foreground/40 disabled:opacity-50"
          >
            <option value="daily">Diario</option>
            <option value="weekly">Semanal</option>
          </select>
          <button className="h-9 rounded-lg border border-foreground/15 px-3 text-sm font-medium">Aplicar</button>
        </form>
      </div>
      {period === "12m" && (
        <p className="text-xs text-foreground/50">En el último año se muestra siempre semanal (diario sería demasiado ruido).</p>
      )}
      <BalanceHistoryChart points={points} granularity={granularity} showFiat={showFiat} showBtc={showBtc} />
    </div>
  );
}
