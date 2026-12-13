import Link from "next/link";
import { ChevronRightIcon } from "@/components/ui/icons";
import { CurrencyTotalsDisplay } from "./currency-totals-display";
import { FinanceOnlyBadge } from "./finance-only-badge";
import { formatMoney } from "@/lib/contract";
import { CURRENCIES, subtractCurrencyTotals, type CurrencyTotals } from "@/lib/currency";
import type { CashCountStatus } from "@/lib/cash-count";

/** "Ingresos: $X" / "Egresos: $X", una línea por moneda con movimiento — chico, al pie de la tarjeta. */
function MonthLine({ label, totals }: { label: string; totals: CurrencyTotals }) {
  const shown = CURRENCIES.filter((c) => c === "ars" || totals[c] !== 0);
  return (
    <p className="truncate text-xs text-foreground/50">
      {label}: {shown.map((c) => formatMoney(totals[c], c)).join(" · ")}
    </p>
  );
}

function hasAny(totals: CurrencyTotals): boolean {
  return CURRENCIES.some((c) => totals[c] !== 0);
}

/** Igual que `MonthLine`, pero en rojo — para "En garantías" (plata que no es de la empresa). */
function GuaranteeLine({ totals }: { totals: CurrencyTotals }) {
  const shown = CURRENCIES.filter((c) => c === "ars" || totals[c] !== 0);
  return (
    <p className="truncate text-xs font-medium text-red-600 dark:text-red-400">
      En garantías: {shown.map((c) => formatMoney(totals[c], c)).join(" · ")}
    </p>
  );
}

/**
 * Cheques diferidos que el banco todavía no debitó (v205): no están en el
 * saldo real. Línea ámbar con lo pendiente y el saldo proyectado (real −
 * pendientes).
 */
export function PendingChecksLines({ balance, pending }: { balance: CurrencyTotals; pending: CurrencyTotals }) {
  const shown = CURRENCIES.filter((c) => pending[c] !== 0);
  const projected = subtractCurrencyTotals(balance, pending);
  return (
    <div className="flex flex-col gap-0.5">
      <p className="truncate text-xs font-medium text-amber-700 dark:text-amber-400">
        Cheques pendientes: {shown.map((c) => formatMoney(pending[c], c)).join(" · ")}
      </p>
      <p className="truncate text-xs text-foreground/60">
        Saldo proyectado:{" "}
        {CURRENCIES.filter((c) => c === "ars" || projected[c] !== 0 || pending[c] !== 0)
          .map((c) => formatMoney(projected[c], c))
          .join(" · ")}
      </p>
    </div>
  );
}

/** Último arqueo/conciliación de la cuenta (v157), para la línea al pie de la tarjeta. */
export type AccountCheckLine = { when: string; status: CashCountStatus };

const CHECK_TEXT: Record<CashCountStatus, { text: string; className: string }> = {
  ok: { text: "✓ Controlada", className: "text-emerald-700 dark:text-emerald-400" },
  adjusted: { text: "Ajustada", className: "text-amber-700 dark:text-amber-400" },
  reviewed: { text: "Revisada", className: "text-foreground/50" },
  pending: { text: "✗ Diferencia sin revisar", className: "font-medium text-red-700 dark:text-red-400" },
};

/**
 * Tarjeta de una cuenta propia (Efectivo, banco, Mercado Pago, Caja fuerte,
 * etc.): nombre + saldo actual arriba, ingresos/egresos de este mes chico
 * abajo — más cuadrada que horizontal para poder mostrar varias por fila
 * (pedido del dueño). Si la cuenta tiene fondos de inversión (v61), suma el
 * desglose "En cuenta" (líquido) / "En fondos" entre el saldo y el mes —
 * sin eso, había que entrar a la cuenta y restar a mano contra "Fondos de
 * inversión" para saber cuánto quedaba disponible. Si tiene garantías
 * activas (plata del cliente, no de la empresa — ver
 * `OwnAccountBalance.guaranteeBalance`), suma una línea roja "En garantías"
 * para que el saldo de la tarjeta reconcilie contra lo que se ve en
 * Movimientos/el ledger mensual (que las excluyen a propósito). Tarjeta
 * entera clickeable hacia la página con el historial completo. Genérica (no
 * depende de `OwnAccountBalance`/`PaymentMethod`) para que la Caja fuerte
 * pueda usarla igual que el resto (ver `AccountsSection`, v44). Si la cuenta
 * es `financeOnly` (ver `PaymentMethod.financeOnly`), se destaca con un
 * borde negro grueso, fondo apenas gris y la etiqueta negra con candado
 * "Solo Finanzas" (`FinanceOnlyBadge`) — quien la ve ya tiene acceso
 * (la lista llega filtrada desde antes), esto es solo para no confundirla
 * con una cuenta sin restricción.
 */
export function AccountCard({
  href,
  name,
  caption,
  balance,
  investedBalance,
  guaranteeBalance,
  monthIncome,
  monthExpense,
  financeOnly,
  lastCheck,
  pendingChecks,
}: {
  href: string;
  name: string;
  /** Aclaración chica bajo el nombre (subcuentas incluidas, o "Efectivo físico" para la Caja fuerte). */
  caption?: string;
  balance: CurrencyTotals;
  /** Cuánto de `balance` está en fondos de inversión — ver `OwnAccountBalance.investedBalance`. `null`/`undefined` = la cuenta no tiene fondos habilitados. */
  investedBalance?: CurrencyTotals | null;
  /** Garantías activas en esta cuenta — ver `OwnAccountBalance.guaranteeBalance`. Sin garantías activas, no se muestra la línea. */
  guaranteeBalance?: CurrencyTotals | null;
  monthIncome: CurrencyTotals;
  monthExpense: CurrencyTotals;
  /** Visible solo para Finanzas/Socio/propietario — ver `OwnAccountBalance.financeOnly`. Resalta la tarjeta con un borde distinto para no confundirla con una cuenta cualquiera. */
  financeOnly?: boolean;
  /** Último arqueo/conciliación; sin ninguno, la línea dice "Sin controlar". */
  lastCheck?: AccountCheckLine | null;
  /** Cheques diferidos pendientes de débito (v205) — ver `OwnAccountBalance.pendingChecks`. */
  pendingChecks?: CurrencyTotals | null;
}) {
  return (
    <Link
      href={href}
      className={`flex h-full flex-col gap-2 rounded-xl border p-3.5 transition-colors hover:bg-foreground/5 ${
        financeOnly ? "border-2 border-foreground bg-foreground/[0.04]" : "border-foreground/10"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{name}</h3>
          {caption && <p className="truncate text-xs text-foreground/50">{caption}</p>}
          {financeOnly && (
            <div className="mt-1">
              <FinanceOnlyBadge />
            </div>
          )}
        </div>
        <ChevronRightIcon className="size-4 shrink-0 text-foreground/30" />
      </div>
      <div>
        <CurrencyTotalsDisplay totals={balance} size="text-lg" />
      </div>
      {investedBalance && (
        <div className="flex flex-col gap-0.5">
          <MonthLine label="En cuenta" totals={subtractCurrencyTotals(balance, investedBalance)} />
          <MonthLine label="En fondos" totals={investedBalance} />
        </div>
      )}
      {guaranteeBalance && hasAny(guaranteeBalance) && <GuaranteeLine totals={guaranteeBalance} />}
      {pendingChecks && hasAny(pendingChecks) && <PendingChecksLines balance={balance} pending={pendingChecks} />}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-foreground/10 pt-2">
        <MonthLine label="Ingresos" totals={monthIncome} />
        <MonthLine label="Egresos" totals={monthExpense} />
        {lastCheck !== undefined && (
          <p className={`truncate text-xs ${lastCheck ? CHECK_TEXT[lastCheck.status].className : "text-foreground/40"}`}>
            {lastCheck ? `${CHECK_TEXT[lastCheck.status].text} ${lastCheck.when}` : "Sin controlar"}
          </p>
        )}
      </div>
    </Link>
  );
}
