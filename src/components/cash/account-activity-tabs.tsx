"use client";

import { useEffect, useState, useSyncExternalStore, type ComponentProps } from "react";
import { TabBar } from "@/components/ui/tabs";
import type { CashCountItem } from "@/lib/cash-count-queries";
import { AccountBalancesPanel } from "./account-balances-panel";
import { CashCountHistory } from "./cash-count-history";

/** Ancla de los arqueos/conciliaciones: la usan el aviso del Home y las líneas de ajuste del historial. */
const ARQUEOS_HASH = "#arqueos";

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/**
 * Historial de una cuenta propia en pestañas (`/caja/saldos/[id]`, v193):
 * «Balances» (resumen por período + detalle mes por mes) y «Conciliaciones»
 * («Arqueos» en una cuenta de efectivo), como estaba antes en la página.
 *
 * Arranca en Balances, salvo que se llegue con `#arqueos`. Las diferencias de
 * arqueo sin revisar se cuentan en la etiqueta de la pestaña para que no
 * queden escondidas.
 */
export function AccountActivityTabs({
  cashCounts,
  ...balances
}: ComponentProps<typeof AccountBalancesPanel> & { cashCounts: CashCountItem[] }) {
  const isCash = balances.isCash ?? false;
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => "",
  );
  const [chosen, setChosen] = useState<number | null>(null);
  const active = chosen ?? (hash === ARQUEOS_HASH ? 1 : 0);

  // Un link a `#arqueos` (p. ej. una línea de ajuste dentro de Balances) abre la pestaña.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === ARQUEOS_HASH) setChosen(1);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function choose(i: number) {
    setChosen(i);
    // Sin el ancla, un link a `#arqueos` vuelve a disparar `hashchange`.
    if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  const pending = cashCounts.filter((c) => !c.matches && !c.reviewedAt).length;
  const countsLabel = isCash ? "Arqueos" : "Conciliaciones";

  return (
    <section id="arqueos" className="flex scroll-mt-20 flex-col gap-3">
      <TabBar
        sections={["Balances", pending > 0 ? `${countsLabel} · ${pending} para revisar` : countsLabel]}
        active={active}
        onChange={choose}
      />
      {active === 0 ? (
        <AccountBalancesPanel {...balances} />
      ) : (
        <CashCountHistory items={cashCounts} isCash={isCash} embedded />
      )}
    </section>
  );
}
