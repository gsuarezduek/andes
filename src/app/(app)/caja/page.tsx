import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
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
  getEmployeeExpenses,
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
import { EmployeeMovementsBoard } from "@/components/cash/employee-movements-board";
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
import { resolveCajaSection } from "@/components/cash/caja-sections";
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
  searchParams: Promise<{
    period?: string;
    from?: string;
    to?: string;
    balPeriod?: string;
    balGranularity?: string;
    tab?: string;
    sub?: string;
    view?: string;
  }>;
}) {
  const user = await requireUser();
  const {
    period: rawPeriod,
    from: rawFrom,
    to: rawTo,
    balPeriod: rawBalPeriod,
    balGranularity: rawBalGranularity,
    tab: rawTab,
    sub: rawSub,
    view: rawView,
  } = await searchParams;
  const section = resolveCajaSection(rawTab, rawSub);
  const period = parseCashPeriod(rawPeriod, rawFrom, rawTo);
  const balPeriod = parseBalanceHistoryPeriod(rawBalPeriod);
  const balGranularity = resolveBalanceHistoryGranularity(balPeriod, parseBalanceHistoryGranularity(rawBalGranularity));
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);

  const isAdmin = hasAdminAccess(user.role);

  // Todas las consultas de la página salen a la vez (v302): en fila sumaban
  // más que el resto de la carga. Lo que depende de otra consulta se encadena
  // adentro. Lo que es solo admin ni se consulta para un empleado.
  const paymentMethodsPromise = prisma.paymentMethod
    .findMany({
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
    })
    // El % de la cuenta y el descuento opcional: Caja → +Ingreso con una
    // reserva vinculada lo carga como pago de la reserva (v212).
    .then((rows) => rows.map(toCashFormMethod));

  const [
    paymentMethods,
    expenseCategories,
    rentalOptions,
    roomBookingOptions,
    usdRate,
    frequentAccountIds,
    periodDetail,
    changeRequests,
    providers,
    unconfirmed,
    unpaidFinished,
    guarantees,
    invoicing,
    invoices,
    adminData,
    employeeData,
  ] = await Promise.all([
    paymentMethodsPromise,
    getExpenseCategoryOptions(prisma),
    getRentalPickerOptions(),
    getRoomBookingPickerOptions(),
    getCurrentUsdRate(),
    paymentMethodsPromise.then((methods) => getFrequentAccountIds(methods.map((m) => m.id))),
    getCashPeriodDetail(period, canSeeFinanceOnly),
    getCashChangeRequests(isAdmin ? "pending" : { requestedById: user.id }, canSeeFinanceOnly),
    getProviderBalances(),
    getUnconfirmedCashMovements(canSeeFinanceOnly),
    getUnpaidFinishedRentals(),
    getGuarantees(canSeeFinanceOnly),
    getInvoicing(canSeeFinanceOnly),
    getInvoices(),
    isAdmin ? getAdminData({ period, balPeriod, balGranularity, canSeeFinanceOnly }) : null,
    isAdmin ? null : getEmployeeData({ period, userId: user.id, canSeeFinanceOnly }),
  ]);

  // pb-20 en el celular: que el «+» flotante (v215) no tape lo último de la lista.
  const movimientos = (
    <div className="flex flex-col gap-5 pb-20 md:pb-0">
      <CashMovementSearch
        refreshKey={randomUUID()}
        paymentMethods={paymentMethods}
        expenseCategories={expenseCategories}
      />

      <MovementLauncher
        usdRate={usdRate?.rate ?? null}
        paymentMethods={paymentMethods}
        rentalOptions={rentalOptions}
        roomBookingOptions={roomBookingOptions}
        expenseCategories={expenseCategories}
        frequentAccountIds={frequentAccountIds}
      />

      {adminData ? (
        <CashPeriodDetail
          data={periodDetail}
          offsets={adminData.offsets}
          deleted={adminData.deleted}
          paymentMethods={paymentMethods}
          expenseCategories={expenseCategories}
          period={period}
        />
      ) : (
        // Un empleado (v217, v225): «Ingresos · Egresos · Mis movimientos».
        // Ingresos de todos y egresos de empleados (sin totales), y lo que
        // cargó él; los egresos de un admin o superior siguen siendo solo para
        // admin. Editar o eliminar queda como pedido a aprobar.
        <EmployeeMovementsBoard
          incomes={periodDetail.incomes}
          expenses={employeeData?.expenses ?? []}
          own={employeeData?.own ?? []}
          period={period}
          paymentMethods={paymentMethods}
          expenseCategories={expenseCategories}
          initialView={rawView === "mine" || rawView === "expenses" ? rawView : "incomes"}
        />
      )}
    </div>
  );

  // Proveedores (cuenta corriente) es visible para cualquier rol — no es info
  // sensible: es operativo (a quién le debemos, cargar un pago/ingreso/egreso)
  // y cualquiera puede necesitarlo. El historial vive en su propia página
  // (`/caja/proveedores/[id]`) — acá solo hace falta el saldo, sin el N+1 de
  // traer el ledger completo de cada uno.
  const proveedores = <ProvidersSection providers={providers} paymentMethods={paymentMethods} />;

  // Asociados, a diferencia de Proveedores, es admin-only (pedido del dueño):
  // no se le muestra a un empleado — ni la pestaña ni `/caja/asociados/[id]`
  // (ver `requireAdmin` ahí).
  const asociados = adminData ? (
    <AssociatesSection associates={adminData.associates} paymentMethods={paymentMethods} />
  ) : undefined;

  // Saldo por cuenta propia — igual que la Caja fuerte (que ahora se muestra
  // acá mismo, como una tarjeta más — ver `AccountsSection`, v44), es la
  // posición de plata real de la empresa, así que solo se calcula/pasa para
  // admin (ver comentario en `CajaTabs`). El historial de cada una vive en
  // `/caja/saldos/[id]` (o `/caja/saldos/caja-fuerte`).
  // "Mover entre cuentas" vive en el header (al lado del valor del USD), no
  // dentro de la pestaña Saldos — las cuentas elegibles como origen/destino
  // (principales + subcuentas + Caja fuerte) y el saldo de cada principal
  // (para avisar si un traspaso dejaría el origen en negativo) se calculan
  // acá en vez de en `AccountsSection`.
  const { options: transferOptions, balances: transferBalances } = buildTransferOptions(
    adminData?.accounts ?? [],
    adminData?.safeBalance ?? emptyCurrencyTotals(),
    adminData?.bitcoinAccounts ?? [],
  );

  const saldos = adminData ? (
    <AccountsSection
      safeBalance={adminData.safeBalance}
      safeMonthIncome={adminData.safeMonthActivity.income}
      safeMonthExpense={adminData.safeMonthActivity.expense}
      accounts={adminData.accounts}
      bitcoinAccounts={adminData.bitcoinAccounts}
      btcPrice={adminData.btcPrice}
      transfers={adminData.transfers}
      totalBalanceHistory={adminData.totalBalanceHistory}
      balPeriod={balPeriod}
      balGranularity={balGranularity}
      lastChecks={adminData.lastChecks}
    />
  ) : undefined;

  // Pendientes (v214): lo que hay que resolver, juntado en una pestaña con
  // su número a la vista (antes eran avisos sueltos arriba de Caja y de
  // Movimientos). Un empleado ve sus pedidos de cambio; cuentan solo los que
  // siguen pendientes.
  const missedDiscounts = adminData?.missedDiscounts ?? 0;
  const openChangeRequests = isAdmin
    ? changeRequests.length
    : changeRequests.filter((c) => c.status === "pending").length;
  const resolverCount = openChangeRequests + unconfirmed.length + unpaidFinished.length + missedDiscounts;
  // Historial de pedidos de cambio ya resueltos (v224): solo admin, como quien aprueba.
  const changeRequestHistoryLink = isAdmin ? (
    <Link href="/caja/pedidos-cambio" className="self-start text-sm text-indigo-600 hover:underline dark:text-indigo-400">
      Ver el historial de pedidos de cambio →
    </Link>
  ) : null;
  const resolver =
    resolverCount === 0 && changeRequests.length === 0 ? (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col items-center gap-1 rounded-xl border border-foreground/10 px-4 py-10 text-center">
          <p className="font-semibold">Todo al día</p>
          <p className="text-sm text-foreground/60">No hay nada pendiente de resolver en Caja.</p>
        </div>
        {changeRequestHistoryLink}
      </div>
    ) : (
      <div className="flex flex-col gap-5">
        <ChangeRequestsSection items={changeRequests} mode={isAdmin ? "approve" : "own"} />
        {changeRequestHistoryLink}
        <MissedCashDiscountBanner count={missedDiscounts} />
        <UnpaidFinishedRentalsSection rentals={unpaidFinished} />
        <UnconfirmedIncomesSection movements={unconfirmed} paymentMethods={paymentMethods} />
      </div>
    );

  // Garantías/depósitos (ver `RentalPayment.isGuarantee`) — visibles y
  // operables (devolver/cobrar/eliminar una cargada por error/editar sus
  // movimientos derivados) para cualquier rol.
  const garantias = (
    <GuaranteesSection
      guarantees={guarantees}
      canExport={isAdmin}
      paymentMethods={paymentMethods}
      expenseCategories={expenseCategories}
    />
  );

  // Facturación (ver `needsInvoice`/modelo `Invoice`) — visible para
  // cualquier rol, mismo criterio que Garantías.
  const facturacion = <InvoicingSection invoicing={invoicing} invoices={invoices} />;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Caja</h1>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <UsdRateBadge current={usdRate} canEdit={isAdmin} />
          {isAdmin && (
            <TransferLauncher
              accounts={transferOptions}
              balances={transferBalances}
              usdRate={usdRate?.rate ?? null}
              btcUsdPrice={adminData?.btcPrice?.usd ?? null}
            />
          )}
        </div>
      </div>

      <CajaTabs
        initialTab={section.tab}
        initialSub={section.sub}
        movimientos={movimientos}
        pendientes={{
          resolver,
          resolverCount,
          garantias,
          garantiasCount: guarantees.active.length,
          facturacion,
          facturacionCount: invoicing.pending.length,
        }}
        asociados={asociados}
        proveedores={proveedores}
        saldos={saldos}
      />
    </div>
  );
}

type AdminDataInput = {
  period: ReturnType<typeof parseCashPeriod>;
  balPeriod: ReturnType<typeof parseBalanceHistoryPeriod>;
  balGranularity: ReturnType<typeof resolveBalanceHistoryGranularity>;
  canSeeFinanceOnly: boolean;
};

/** Lo de Caja que es solo admin: saldos, asociados, traspasos, eliminados y descuentos sin marcar. */
async function getAdminData({ period, balPeriod, balGranularity, canSeeFinanceOnly }: AdminDataInput) {
  const bitcoinPromise = getBitcoinAccountBalances(canSeeFinanceOnly);
  const [
    offsets,
    deleted,
    associates,
    safeMonthActivity,
    accounts,
    bitcoinAccounts,
    btcPrice,
    safeBalance,
    totalBalanceHistory,
    transfers,
    lastChecks,
    missedDiscounts,
  ] = await Promise.all([
    getCashPeriodOffsets(period),
    getDeletedCashMovements(period),
    getAssociateBalances(),
    getSafeMonthActivity(),
    getOwnAccountBalances(canSeeFinanceOnly),
    // Cuentas en bitcoins: van aparte en Saldos (no son plata disponible). El
    // precio solo se consulta si hay alguna que mostrar.
    bitcoinPromise,
    bitcoinPromise.then((list) => (list.length > 0 ? getBtcPrice() : null)),
    getSafeBalance(),
    getTotalOwnBalanceHistory(balPeriod, balGranularity, new Date(), canSeeFinanceOnly),
    // Cuentas de Finanzas que quien mira no ve: sus traspasos con cuentas
    // visibles aparecen como "Cuenta reservada" (ver `getAccountTransfers`).
    financeOnlyAccountIds(canSeeFinanceOnly).then((maskAccountIds) => getAccountTransfers({ limit: 10, maskAccountIds })),
    getLastCheckLines(),
    countMissedCashDiscounts(),
  ]);
  return {
    offsets,
    deleted,
    associates,
    safeMonthActivity,
    accounts,
    bitcoinAccounts,
    btcPrice,
    safeBalance,
    totalBalanceHistory,
    transfers,
    lastChecks,
    missedDiscounts,
  };
}

/** Lo que ve un empleado además de los ingresos (v217, v225): egresos de empleados y lo que cargó él. */
async function getEmployeeData({
  period,
  userId,
  canSeeFinanceOnly,
}: Pick<AdminDataInput, "period" | "canSeeFinanceOnly"> & { userId: string }) {
  const [expenses, own] = await Promise.all([
    getEmployeeExpenses(period, canSeeFinanceOnly),
    getOwnCashMovements(userId, currentMonth()),
  ]);
  return { expenses, own };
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
