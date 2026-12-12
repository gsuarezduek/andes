"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { TabBar } from "@/components/ui/tabs";
import type { CashCountItem } from "@/lib/cash-count-queries";
import type { AccountLedgerEntry } from "@/lib/account-ledger";
import { formatDateInput } from "@/lib/datetime";
import {
  invoicingMonthOptions,
  invoicingPeriodCaption,
  isInInvoicingPeriod,
  type InvoicingPeriod,
} from "@/lib/invoicing-period";
import { AccountBalancesPanel, type LedgerProps } from "./account-balances-panel";
import { AccountCategoriesPanel, AccountCommissionsPanel, AccountYieldsPanel } from "./account-tab-panels";
import { CashCountHistory } from "./cash-count-history";
import { DatePeriodPicker } from "./date-period-picker";

/** Ancla de los arqueos/conciliaciones: la usan el aviso del Home y las líneas de ajuste del historial. */
const ARQUEOS_HASH = "#arqueos";

type TabKey = "balances" | "commissions" | "yields" | "categories" | "counts";

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/**
 * Historial de una cuenta propia en pestañas (`/caja/saldos/[id]`, v193/v196):
 * «Balances» (resumen + detalle mes por mes), «Comisiones» y «Rendimientos»
 * (solo si la cuenta los tiene o los tuvo), «Por categoría» y
 * «Conciliaciones» («Arqueos» en una cuenta de efectivo), como estaba antes.
 * Las cuatro primeras comparten el período (arranca en el mes actual):
 * cambiar de pestaña no lo pierde. Conciliaciones tiene su propio selector.
 *
 * Arranca en Balances, salvo que se llegue con `#arqueos`. Las diferencias de
 * arqueo sin revisar se cuentan en la etiqueta de la pestaña para que no
 * queden escondidas.
 */
export function AccountActivityTabs({
  entries,
  cashCounts,
  showYields,
  showCommissions,
  commissionCategoryIds,
  ...ledger
}: LedgerProps & {
  /** Todas las líneas de la cuenta (`buildAccountLedgerEntries`), más reciente primero. */
  entries: AccountLedgerEntry[];
  cashCounts: CashCountItem[];
  /** La cuenta rinde (fondos o sobre el saldo). */
  showYields: boolean;
  /** La cuenta tiene comisión automática configurada. */
  showCommissions: boolean;
  /** Categorías de egreso de comisiones (por id). */
  commissionCategoryIds: string[];
}) {
  const isCash = ledger.isCash ?? false;
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => "",
  );
  const [chosen, setChosen] = useState<TabKey | null>(null);
  const [currentMonth] = useState(() => formatDateInput(new Date()).slice(0, 7));
  const [period, setPeriod] = useState<InvoicingPeriod>({ kind: "month", month: currentMonth });

  // Un link a `#arqueos` (p. ej. una línea de ajuste dentro de Balances) abre la pestaña.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === ARQUEOS_HASH) setChosen("counts");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const monthOptions = useMemo(
    () => invoicingMonthOptions(entries.map((e) => formatDateInput(e.createdAt)), new Date()),
    [entries],
  );
  const inPeriod = useMemo(
    () => entries.filter((e) => isInInvoicingPeriod(formatDateInput(e.createdAt), period)),
    [entries, period],
  );
  const caption = invoicingPeriodCaption(period);

  const hadYields = useMemo(() => entries.some((e) => e.kind === "fundYield"), [entries]);
  const hadCommissions = useMemo(() => {
    const categories = new Set(commissionCategoryIds);
    return entries.some(
      (e) =>
        e.kind === "movement" &&
        e.movement.type === "expense" &&
        (e.movement.isCommission || (e.movement.categoryId != null && categories.has(e.movement.categoryId))),
    );
  }, [entries, commissionCategoryIds]);

  const pending = cashCounts.filter((c) => !c.matches && !c.reviewedAt).length;
  const countsLabel = isCash ? "Arqueos" : "Conciliaciones";
  const tabs: { key: TabKey; label: string }[] = [
    { key: "balances", label: "Balances" },
    ...(showCommissions || hadCommissions ? [{ key: "commissions" as const, label: "Comisiones" }] : []),
    ...(showYields || hadYields ? [{ key: "yields" as const, label: "Rendimientos" }] : []),
    { key: "categories", label: "Por categoría" },
    { key: "counts", label: pending > 0 ? `${countsLabel} · ${pending} para revisar` : countsLabel },
  ];
  const wanted = chosen ?? (hash === ARQUEOS_HASH ? "counts" : "balances");
  const active = tabs.some((t) => t.key === wanted) ? wanted : "balances";

  function choose(i: number) {
    setChosen(tabs[i].key);
    // Sin el ancla, un link a `#arqueos` vuelve a disparar `hashchange`.
    if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  const lists = { paymentMethods: ledger.paymentMethods, expenseCategories: ledger.expenseCategories };
  const periodKey = period.kind === "month" ? period.month : period.kind === "range" ? `${period.from}:${period.to}` : "all";

  return (
    <section id="arqueos" className="flex scroll-mt-20 flex-col gap-3">
      <TabBar sections={tabs.map((t) => t.label)} active={tabs.findIndex((t) => t.key === active)} onChange={choose} />
      {active !== "counts" && (
        <DatePeriodPicker idPrefix="account_tabs" period={period} monthOptions={monthOptions} onChange={setPeriod} />
      )}
      {active === "balances" && (
        <AccountBalancesPanel
          {...ledger}
          entries={inPeriod}
          caption={caption}
          openMonthKey={period.kind === "month" ? period.month : currentMonth}
          periodKey={periodKey}
          showYields={showYields || hadYields}
        />
      )}
      {active === "commissions" && (
        <AccountCommissionsPanel
          entries={inPeriod}
          caption={caption}
          commissionCategoryIds={commissionCategoryIds}
          {...lists}
        />
      )}
      {active === "yields" && (
        <AccountYieldsPanel entries={inPeriod} caption={caption} onBalance={ledger.yieldsOnBalance ?? false} />
      )}
      {active === "categories" && <AccountCategoriesPanel entries={inPeriod} caption={caption} {...lists} />}
      {active === "counts" && <CashCountHistory items={cashCounts} isCash={isCash} embedded />}
    </section>
  );
}
