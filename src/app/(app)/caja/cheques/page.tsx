import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import { ButtonLink } from "@/components/ui/button";
import { CajaSectionNav } from "@/components/cash/caja-section-nav";
import { CheckLauncher } from "@/components/cash/check-launcher";
import { ChecksBoard, type CheckWeekView } from "@/components/cash/checks-board";
import { getExpenseCategoryOptions } from "@/lib/commissions-sync";
import { getChecks } from "@/lib/deferred-checks-server";
import { groupChecksByWeek, weekLabel, type CheckStatus } from "@/lib/deferred-check";
import { formatMoney } from "@/lib/contract";
import { formatDateInput } from "@/lib/datetime";
import { CURRENCIES, emptyCurrencyTotals } from "@/lib/currency";

export const metadata: Metadata = { title: "Cheques pendientes — Caja — Andes" };

const TABS: { status: CheckStatus; label: string }[] = [
  { status: "pending", label: "Pendientes" },
  { status: "debited", label: "Debitados" },
  { status: "voided", label: "Anulados" },
];

/** Debitados y anulados: los más recientes (los pendientes van todos). */
const HISTORY_LIMIT = 300;

/**
 * Cheques diferidos (v205): los pendientes de débito agrupados por semana de
 * cobro con el total de cada una, y desde acá cambiar la fecha de cobro,
 * marcarlos como debitados en la fecha real o anularlos. Debitados y
 * anulados en sus pestañas. Admin, como Saldos: es la posición de plata.
 * "+ Cargar cheque" (v209) abre el formulario de egreso con el cheque fijo.
 */
export default async function ChecksPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; account?: string; order?: string }>;
}) {
  const user = await requireAdmin();
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);
  const params = await searchParams;
  const status: CheckStatus = TABS.some((t) => t.status === params.status) ? (params.status as CheckStatus) : "pending";
  // Pendientes: del cobro más cercano al más lejano; el resto, lo último primero.
  const order = params.order === "asc" || params.order === "desc" ? params.order : status === "pending" ? "asc" : "desc";
  const accountId = params.account || "";
  const now = new Date();

  const [checks, accounts, paymentMethods, expenseCategories] = await Promise.all([
    getChecks({
      status,
      accountIds: accountId ? [accountId] : [],
      canSeeFinanceOnly,
      order,
      limit: status === "pending" ? undefined : HISTORY_LIMIT,
      now,
    }),
    prisma.paymentMethod.findMany({
      where: {
        ownership: "own",
        parentId: null,
        isBitcoin: false,
        ...(canSeeFinanceOnly ? {} : { financeOnly: false }),
      },
      orderBy: { ordering: "asc" },
      select: { id: true, name: true },
    }),
    // "+ Cargar cheque": los mismos medios que "+ Egreso" (el formulario deja
    // solo las cuentas propias como origen del cheque).
    prisma.paymentMethod.findMany({
      where: { active: true, isBitcoin: false, ...(canSeeFinanceOnly ? {} : { financeOnly: false }) },
      orderBy: { ordering: "asc" },
      select: { id: true, name: true, requiresNote: true, ownership: true, parentId: true },
    }),
    getExpenseCategoryOptions(prisma),
  ]);

  // El cheque más su comisión: lo que el banco va a debitar ese día.
  const debitOf = (c: { amount: number; commission: number | null }) => c.amount + (c.commission ?? 0);
  const total = emptyCurrencyTotals();
  for (const c of checks) total[c.currency] += debitOf(c);
  const anyCommission = checks.some((c) => c.commission != null);
  const weeks: CheckWeekView[] = groupChecksByWeek(checks, debitOf).map((w) => ({
    key: w.start,
    label: weekLabel(w),
    total: w.total,
    current: formatDateInput(now) >= w.start && formatDateInput(now) <= w.end,
    checks: w.items,
  }));

  const href = (next: { status?: string; account?: string; order?: string }) => {
    const q = new URLSearchParams();
    const s = next.status ?? status;
    if (s !== "pending") q.set("status", s);
    const a = next.account ?? accountId;
    if (a) q.set("account", a);
    if (next.order) q.set("order", next.order);
    const qs = q.toString();
    return `/caja/cheques${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <CajaSectionNav active="cheques" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Cheques diferidos</h1>
          <HelpTip>
            Un cheque resta del saldo de su cuenta en la fecha de cobro, no en la de emisión. Hasta entonces queda pendiente
            de débito y no entra en el saldo real ni en los arqueos. Al llegar el día pasa solo a debitado; si el banco lo
            debitó otro día, corregí la fecha.
          </HelpTip>
        </div>
      </div>

      <CheckLauncher
        paymentMethods={paymentMethods}
        expenseCategories={expenseCategories}
        defaultAccountId={accountId || undefined}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {TABS.map((t) => (
            <Link
              key={t.status}
              href={href({ status: t.status })}
              aria-current={t.status === status ? "page" : undefined}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                t.status === status
                  ? "bg-foreground text-background"
                  : "border border-foreground/15 text-foreground/60 hover:border-foreground/30"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>
        <form className="ml-auto flex items-center gap-2">
          {status !== "pending" && <input type="hidden" name="status" value={status} />}
          <select
            name="account"
            defaultValue={accountId}
            aria-label="Cuenta"
            className="h-9 max-w-[12rem] rounded-lg border border-foreground/15 bg-transparent px-2 text-sm outline-none focus:border-foreground/40"
          >
            <option value="">Todas las cuentas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button className="h-9 rounded-lg border border-foreground/15 px-3 text-sm font-medium">Filtrar</button>
        </form>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-foreground/10 bg-foreground/5 px-4 py-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-foreground/50">
            {status === "pending" ? "Pendiente de débito" : status === "debited" ? "Debitado" : "Anulado"} ({checks.length})
          </p>
          <p className="text-2xl font-bold">
            {CURRENCIES.filter((c) => c === "ars" || total[c] !== 0)
              .map((c) => formatMoney(Math.round(total[c] * 100) / 100, c))
              .join(" · ")}
          </p>
          {anyCommission && <p className="text-xs text-foreground/50">Incluye la comisión automática de cada cheque.</p>}
        </div>
        <Link
          href={href({ order: order === "asc" ? "desc" : "asc" })}
          className="text-sm font-medium text-foreground/70 underline"
        >
          Fecha de cobro {order === "asc" ? "↑ más cercana primero" : "↓ más lejana primero"}
        </Link>
      </div>

      <ChecksBoard weeks={weeks} status={status} todayKey={formatDateInput(now)} />

      {status !== "pending" && checks.length === HISTORY_LIMIT && (
        <p className="text-xs text-foreground/50">Se muestran los {HISTORY_LIMIT} más recientes.</p>
      )}

      <ButtonLink href="/caja?tab=saldos" variant="secondary">
        Volver a Saldos
      </ButtonLink>
    </div>
  );
}
