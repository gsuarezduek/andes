"use client";

import { useState, type ReactNode } from "react";
import { CajaSubTabBar, CajaTabBar, type CajaTabBarItem } from "./caja-tab-bar";
import { CAJA_TABS, DEFAULT_SUB, type CajaSubKey, type CajaTabKey } from "./caja-sections";

export type CajaPendingPanels = {
  resolver: ReactNode;
  resolverCount: number;
  garantias: ReactNode;
  /** Garantías activas: se muestran en la sub-pestaña, no suman al aviso (esperan la devolución del auto). */
  garantiasCount: number;
  facturacion: ReactNode;
  facturacionCount: number;
};

/**
 * Caja en cuatro pestañas (v214, ver `caja-sections.ts`): Movimientos,
 * Pendientes (n), Cuentas ctes. y Saldos. Los paneles ya vienen renderizados
 * desde el server component; acá solo se elige cuál mostrar. Saldos y
 * Asociados llegan `undefined` para un no-admin, así que ni aparecen.
 *
 * La pestaña y la sub-pestaña quedan en la URL (`?tab=&sub=`, con
 * `replaceState`), así sobreviven a recargar y al botón Atrás de una página
 * de detalle. La pestaña inicial la resuelve la página (`resolveCajaSection`).
 */
export function CajaTabs({
  initialTab,
  initialSub,
  movimientos,
  pendientes,
  proveedores,
  asociados,
  saldos,
}: {
  initialTab: CajaTabKey;
  initialSub?: CajaSubKey;
  movimientos: ReactNode;
  pendientes: CajaPendingPanels;
  proveedores: ReactNode;
  asociados?: ReactNode;
  saldos?: ReactNode;
}) {
  const visibleTabs = CAJA_TABS.filter((t) => t.key !== "saldos" || saldos !== undefined);
  const startTab = visibleTabs.some((t) => t.key === initialTab) ? initialTab : "movimientos";
  const [tab, setTab] = useState<CajaTabKey>(startTab);
  const [subs, setSubs] = useState<Partial<Record<CajaTabKey, CajaSubKey>>>(() => ({
    ...DEFAULT_SUB,
    ...(initialSub && startTab === initialTab ? { [startTab]: initialSub } : {}),
  }));
  // Asociados es solo admin: sin el panel, Cuentas ctes. es solo Proveedores.
  const sub = tab === "proveedores" && asociados === undefined ? "proveedores" : subs[tab];

  // Lo que hay que hacer: el aviso en la pestaña. Las garantías activas no
  // cuentan (esperan la devolución del auto, no son una tarea).
  const pendingCount = pendientes.resolverCount + pendientes.facturacionCount;

  function syncUrl(nextTab: CajaTabKey, nextSub: CajaSubKey | undefined) {
    const url = new URL(window.location.href);
    if (nextTab === "movimientos") url.searchParams.delete("tab");
    else url.searchParams.set("tab", nextTab);
    if (nextSub && nextSub !== DEFAULT_SUB[nextTab]) url.searchParams.set("sub", nextSub);
    else url.searchParams.delete("sub");
    window.history.replaceState(window.history.state, "", url);
  }

  function selectTab(key: string) {
    const next = key as CajaTabKey;
    setTab(next);
    syncUrl(next, subs[next]);
  }

  function selectSub(key: string) {
    const next = key as CajaSubKey;
    setSubs((s) => ({ ...s, [tab]: next }));
    syncUrl(tab, next);
  }

  const tabItems: CajaTabBarItem[] = visibleTabs.map((t) => ({
    key: t.key,
    label: t.label,
    count: t.key === "pendientes" ? pendingCount : undefined,
  }));

  return (
    <div className="flex flex-col gap-4">
      <CajaTabBar items={tabItems} active={tab} onSelect={selectTab} />

      {tab === "movimientos" && (
        <>
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => selectTab("pendientes")}
              className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left text-sm text-amber-900 dark:text-amber-200"
            >
              <span>
                <span className="font-semibold">
                  {pendingCount} {pendingCount === 1 ? "cosa pendiente" : "cosas pendientes"}
                </span>{" "}
                por resolver
              </span>
              <span aria-hidden className="font-medium">
                Ver →
              </span>
            </button>
          )}
          {movimientos}
        </>
      )}

      {tab === "pendientes" && (
        <>
          <CajaSubTabBar
            items={[
              { key: "resolver", label: "Por resolver", count: pendientes.resolverCount },
              { key: "garantias", label: "Garantías", count: pendientes.garantiasCount },
              { key: "facturacion", label: "Facturación", count: pendientes.facturacionCount },
            ]}
            active={sub ?? "resolver"}
            onSelect={selectSub}
          />
          {sub === "garantias" ? pendientes.garantias : sub === "facturacion" ? pendientes.facturacion : pendientes.resolver}
        </>
      )}

      {tab === "proveedores" && (
        <>
          {asociados !== undefined && (
            <CajaSubTabBar
              items={[
                { key: "proveedores", label: "Proveedores" },
                { key: "asociados", label: "Asociados" },
              ]}
              active={sub ?? "proveedores"}
              onSelect={selectSub}
            />
          )}
          {sub === "asociados" && asociados !== undefined ? asociados : proveedores}
        </>
      )}

      {tab === "saldos" && saldos !== undefined && (
        <>
          <CajaSubTabBar
            items={[
              { key: "cuentas", label: "Cuentas" },
              { key: "cheques", label: "Cheques", href: "/caja/cheques" },
            ]}
            active="cuentas"
          />
          {saldos}
        </>
      )}
    </div>
  );
}
