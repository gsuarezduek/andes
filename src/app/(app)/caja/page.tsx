import type { Metadata } from "next";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { getLastChecksByAccount } from "@/lib/cash-count-queries";
import { shortCountWhen } from "@/lib/cash-count";
import type { AccountCheckLine } from "@/components/cash/account-card";
import { prisma } from "@/lib/prisma";
import { getExpenseCategoryOptions } from "@/lib/commissions-sync";
import {
  currentMonth,
  getCashPeriodDetail,
  getCashPeriodOffsets,
  getDeletedCashMovements,
  getBitcoinAccountBalances,
  getCashSearchIndex,
  getGuarantees,
  getInvoicing,
  getOwnAccountBalances,
  getOwnCashMovements,
  getRentalPickerOptions,
  getRoomBookingPickerOptions,
  getTotalOwnBalanceHistory,
  getUnconfirmedCashMovements,
  getUnpaidFinishedRentals,
  parseCashPeriod,
  getCashChangeRequests,
} from "@/lib/cash";
import { getInvoices } from "@/lib/invoices";
import { getSafeBalance, getSafeMonthActivity } from "@/lib/safe";
import { getProviderBalances } from "@/lib/providers";
import { getAssociateBalances } from "@/lib/associates";
import { MovementLauncher } from "@/components/cash/movement-launcher";
import { getFrequentAccountIds } from "@/lib/cash-frequent-accounts";
import { CashMovementSearch } from "@/components/cash/cash-movement-search";
import { CashPeriodDetail } from "@/components/cash/cash-period-detail";
import { IncomesBoard } from "@/components/cash/incomes-board";
import { CashOwnList } from "@/components/cash/cash-own-list";
import { ChangeRequestsSection } from "@/components/cash/change-requests-section";
import { UnpaidFinishedRentalsSection } from "@/components/cash/unpaid-finished-rentals-section";
import { MissedCashDiscountBanner } from "@/components/cash/missed-cash-discount-banner";
import { getCashDiscountAccount } from "@/lib/payment-discounts-server";
import { findMissedCashDiscountRentals } from "@/lib/cash-discount-fix-server";
import { UnconfirmedIncomesSection } from "@/components/cash/unconfirmed-incomes-section";
import { ProvidersSection } from "@/components/cash/providers-section";
import { AssociatesSection } from "@/components/cash/associates-section";
import { AccountsSection } from "@/components/cash/accounts-section";
import { GuaranteesSection } from "@/components/cash/guarantees-section";
import { InvoicingSection } from "@/components/cash/invoicing-section";
import { CajaTabs } from "@/components/cash/caja-tabs";
import { UsdRateBadge } from "@/components/cash/usd-rate-badge";
import { TransferLauncher } from "@/components/cash/transfer-launcher";
import { getCurrentUsdRate } from "@/lib/usd-rate-queries";
import { toCashFormMethod } from "@/lib/cash-form-methods";
import { getBtcPrice } from "@/lib/btc-price";
import { getAccountTransfers } from "@/lib/account-transfers-queries";
import { buildTransferOptions } from "@/lib/account-transfers";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { emptyCurrencyTotals } from "@/lib/currency";
import {
  parseBalanceHistoryPeriod,
  parseBalanceHistoryGranularity,
  resolveBalanceHistoryGranularity,
} from "@/lib/balance-history";

export const metadata: Metadata = { title: "Caja — Andes" };

export default async function CajaPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; balPeriod?: string; balGranularity?: string }>;
}) {
  const user = await requireUser();
  const {
    period: rawPeriod,
    from: rawFrom,
    to: rawTo,
    balPeriod: rawBalPeriod,
    balGranularity: rawBalGranularity,
  } = await searchParams;
  const period = parseCashPeriod(rawPeriod, rawFrom, rawTo);
  const balPeriod = parseBalanceHistoryPeriod(rawBalPeriod);
  const balGranularity = resolveBalanceHistoryGranularity(balPeriod, parseBalanceHistoryGranularity(rawBalGranularity));
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);

  const [rawPaymentMethods, expenseCategories, rentalOptions, roomBookingOptions, usdRate] = await Promise.all([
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
    }),
    getExpenseCategoryOptions(prisma),
    getRentalPickerOptions(),
    getRoomBookingPickerOptions(),
    getCurrentUsdRate(),
  ]);
  // El % de la cuenta y el descuento opcional: Caja → +Ingreso con una
  // reserva vinculada lo carga como pago de la reserva (v212).
  const paymentMethods = rawPaymentMethods.map(toCashFormMethod);

  const isAdmin = hasAdminAccess(user.role);
  const periodDetail = await getCashPeriodDetail(period, canSeeFinanceOnly);

  const changeRequests = await getCashChangeRequests(
    isAdmin ? "pending" : { requestedById: user.id },
    canSeeFinanceOnly,
  );

  const movimientos = (
    <div className="flex flex-col gap-5">
      <ChangeRequestsSection items={changeRequests} mode={isAdmin ? "approve" : "own"} />
      <CashMovementSearch
        index={await getCashSearchIndex(isAdmin, canSeeFinanceOnly)}
        paymentMethods={paymentMethods}
        expenseCategories={expenseCategories}
      />

      <MovementLauncher
        usdRate={usdRate?.rate ?? null}
        paymentMethods={paymentMethods}
        rentalOptions={rentalOptions}
        roomBookingOptions={roomBookingOptions}
        expenseCategories={expenseCategories}
        frequentAccountIds={await getFrequentAccountIds(paymentMethods.map((m) => m.id))}
      />

      <UnconfirmedIncomesSection
        movements={await getUnconfirmedCashMovements(canSeeFinanceOnly)}
        paymentMethods={paymentMethods}
      />

      {isAdmin ? (
        <CashPeriodDetail
          data={periodDetail}
          offsets={await getCashPeriodOffsets(period)}
          deleted={await getDeletedCashMovements(period)}
          paymentMethods={paymentMethods}
          expenseCategories={expenseCategories}
          period={period}
        />
      ) : (
        <>
          {/* Los ingresos se ven completos, sin restricción, para cualquier
              rol — a diferencia de los egresos, que un no-admin sigue viendo
              solo entre "Mis movimientos" (más abajo). En las dos, editar o
              eliminar queda como pedido a aprobar (ver ChangeRequestsSection). */}
          <IncomesBoard
            incomes={periodDetail.incomes}
            period={period}
            paymentMethods={paymentMethods}
            expenseCategories={expenseCategories}
          />
          <CashOwnList
            items={await getOwnCashMovements(user.id, currentMonth())}
            paymentMethods={paymentMethods}
            expenseCategories={expenseCategories}
          />
        </>
      )}
    </div>
  );

  // Proveedores (cuenta corriente) es visible para cualquier rol — no es info
  // sensible: es operativo (a quién le debemos, cargar un pago/ingreso/egreso)
  // y cualquiera puede necesitarlo. El historial vive en su propia página
  // (`/caja/proveedores/[id]`) — acá solo hace falta el saldo, sin el N+1 de
  // traer el ledger completo de cada uno.
  const proveedores = <ProvidersSection providers={await getProviderBalances()} paymentMethods={paymentMethods} />;

  // Asociados, a diferencia de Proveedores, es admin-only (pedido del dueño):
  // no se le muestra a un empleado — ni la pestaña ni `/caja/asociados/[id]`
  // (ver `requireAdmin` ahí).
  const asociados = isAdmin ? (
    <AssociatesSection associates={await getAssociateBalances()} paymentMethods={paymentMethods} />
  ) : undefined;

  // Saldo por cuenta propia — igual que la Caja fuerte (que ahora se muestra
  // acá mismo, como una tarjeta más — ver `AccountsSection`, v44), es la
  // posición de plata real de la empresa, así que solo se calcula/pasa para
  // admin (ver comentario en `CajaTabs`). El historial de cada una vive en
  // `/caja/saldos/[id]` (o `/caja/saldos/caja-fuerte`).
  const safeMonthActivity = isAdmin ? await getSafeMonthActivity() : null;
  const accounts = isAdmin ? await getOwnAccountBalances(canSeeFinanceOnly) : [];
  // Cuentas en bitcoins: van aparte en Saldos (no son plata disponible). El
  // precio solo se consulta si hay alguna que mostrar.
  const bitcoinAccounts = isAdmin ? await getBitcoinAccountBalances(canSeeFinanceOnly) : [];
  const btcPrice = bitcoinAccounts.length > 0 ? await getBtcPrice() : null;
  const safeBalance = isAdmin ? await getSafeBalance() : emptyCurrencyTotals();
  const totalBalanceHistory = isAdmin
    ? await getTotalOwnBalanceHistory(balPeriod, balGranularity, new Date(), canSeeFinanceOnly)
    : [];
  // Cuentas de Finanzas que quien mira no ve: sus traspasos con cuentas
  // visibles aparecen como "Cuenta reservada" (ver `getAccountTransfers`).
  const financeOnlyIds = await financeOnlyAccountIds(canSeeFinanceOnly);

  // "Mover entre cuentas" vive en el header (al lado del valor del USD), no
  // dentro de la pestaña Saldos — las cuentas elegibles como origen/destino
  // (principales + subcuentas + Caja fuerte) y el saldo de cada principal
  // (para avisar si un traspaso dejaría el origen en negativo) se calculan
  // acá en vez de en `AccountsSection`.
  const { options: transferOptions, balances: transferBalances } = buildTransferOptions(
    accounts,
    safeBalance,
    bitcoinAccounts,
  );

  const saldos = isAdmin ? (
    <AccountsSection
      safeBalance={safeBalance}
      safeMonthIncome={safeMonthActivity!.income}
      safeMonthExpense={safeMonthActivity!.expense}
      accounts={accounts}
      bitcoinAccounts={bitcoinAccounts}
      btcPrice={btcPrice}
      transfers={await getAccountTransfers({ limit: 10, maskAccountIds: financeOnlyIds })}
      totalBalanceHistory={totalBalanceHistory}
      balPeriod={balPeriod}
      balGranularity={balGranularity}
      lastChecks={await getLastCheckLines()}
    />
  ) : undefined;

  // Garantías/depósitos (ver `RentalPayment.isGuarantee`) — visibles y
  // operables (devolver/cobrar/eliminar una cargada por error/editar sus
  // movimientos derivados) para cualquier rol.
  const garantias = (
    <GuaranteesSection
      guarantees={await getGuarantees(canSeeFinanceOnly)}
      canExport={isAdmin}
      paymentMethods={paymentMethods}
      expenseCategories={expenseCategories}
    />
  );

  // Facturación (ver `needsInvoice`/modelo `Invoice`) — visible para
  // cualquier rol, mismo criterio que Garantías.
  const facturacion = (
    <InvoicingSection invoicing={await getInvoicing(canSeeFinanceOnly)} invoices={await getInvoices()} />
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Caja</h1>
          <p className="text-sm text-foreground/60">Registrá ingresos y egresos de las reservas.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <UsdRateBadge current={usdRate} canEdit={isAdmin} />
          {isAdmin && (
            <TransferLauncher
              accounts={transferOptions}
              balances={transferBalances}
              usdRate={usdRate?.rate ?? null}
              btcUsdPrice={btcPrice?.usd ?? null}
            />
          )}
        </div>
      </div>

      <UnpaidFinishedRentalsSection rentals={await getUnpaidFinishedRentals()} />

      {isAdmin && <MissedCashDiscountBanner count={await countMissedCashDiscounts()} />}

      <CajaTabs
        movimientos={movimientos}
        asociados={asociados}
        proveedores={proveedores}
        garantias={garantias}
        facturacion={facturacion}
        saldos={saldos}
        showCheques={isAdmin}
      />
    </div>
  );
}

/** Último arqueo/conciliación de cada cuenta, formateado para su tarjeta en Saldos (v157). */
async function getLastCheckLines(): Promise<Record<string, AccountCheckLine>> {
  const checks = await getLastChecksByAccount();
  const now = new Date();
  return Object.fromEntries(
    Object.entries(checks).map(([id, c]) => [id, { when: shortCountWhen(c.createdAt, now), status: c.status }]),
  );
}

/** Reservas con el descuento en efectivo sin marcar (v200); 0 si no hay % configurado. */
async function countMissedCashDiscounts(): Promise<number> {
  const account = await getCashDiscountAccount();
  return account ? (await findMissedCashDiscountRentals(account)).length : 0;
}
