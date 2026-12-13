"use client";

import { Suspense, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { TabBar } from "@/components/ui/tabs";
import { CAJA_SECTIONS, type CajaSectionKey } from "./caja-sections";

/**
 * Caja partida en pestañas: "Movimientos" (Ingreso/Egreso), "Asociados"
 * (resumen por asociado, admin-only — ver abajo), "Cuentas corrientes"
 * (ex-"Proveedores", cuenta corriente por proveedor), "Garantías" (depósitos
 * tomados/devueltos, ver `RentalPayment.isGuarantee`) y "Saldos" (ex-"Cuentas
 * propias": saldo + historial de cada cuenta propia, cada una en su propia
 * página — solo admin, ver abajo) y "Facturación" (ingresos marcados "Hay que
 * facturar" + el libro de facturas cargadas). La Caja fuerte ya no tiene
 * pestaña propia: es una tarjeta más dentro de Saldos (v44, ver
 * `AccountsSection`). "Movimientos", "Cuentas corrientes", "Garantías" y
 * "Facturación" son visibles para cualquier rol (lo que cada una muestra por
 * dentro ya varía por rol, ver `caja/page.tsx`); "Saldos" y "Asociados"
 * directamente no se pasan (quedan `undefined`) para un no-admin, así que ni
 * su pestaña aparece — "Saldos" es la posición de plata real de la empresa,
 * "Asociados" es admin-only a pedido del dueño. Ya vienen renderizadas desde
 * el server component; acá solo se elige cuál mostrar (mismo patrón que
 * RentalDetailTabs).
 *
 * «Cheques» (v205, solo admin: `showCheques`) no es un panel: es la página
 * `/caja/cheques`, y la pestaña navega ahí.
 *
 * Pestaña inicial: lee `?tab=` (ver `CajaSectionNav`, usado en las páginas de
 * detalle de proveedor/asociado/cuenta) para poder volver directo a la
 * sección de la que se vino, en vez de siempre abrir en "Movimientos".
 */
export function CajaTabs(props: {
  movimientos: ReactNode;
  asociados?: ReactNode;
  proveedores: ReactNode;
  garantias?: ReactNode;
  facturacion?: ReactNode;
  saldos?: ReactNode;
  showCheques?: boolean;
}) {
  return (
    <Suspense fallback={<CajaTabsContent {...props} initialTab={null} />}>
      <CajaTabsWithInitialTab {...props} />
    </Suspense>
  );
}

function CajaTabsWithInitialTab(props: {
  movimientos: ReactNode;
  asociados?: ReactNode;
  proveedores: ReactNode;
  garantias?: ReactNode;
  facturacion?: ReactNode;
  saldos?: ReactNode;
  showCheques?: boolean;
}) {
  const searchParams = useSearchParams();
  return <CajaTabsContent {...props} initialTab={searchParams.get("tab")} />;
}

function CajaTabsContent({
  movimientos,
  asociados,
  proveedores,
  garantias,
  facturacion,
  saldos,
  showCheques = false,
  initialTab,
}: {
  movimientos: ReactNode;
  asociados?: ReactNode;
  proveedores: ReactNode;
  garantias?: ReactNode;
  facturacion?: ReactNode;
  saldos?: ReactNode;
  showCheques?: boolean;
  initialTab: string | null;
}) {
  const panels: Partial<Record<CajaSectionKey, ReactNode>> = {
    movimientos,
    asociados,
    proveedores,
    garantias,
    facturacion,
    saldos,
  };
  const router = useRouter();
  const entries = CAJA_SECTIONS.filter((s) => (s.href ? s.key === "cheques" && showCheques : panels[s.key] !== undefined));
  const initialIndex = Math.max(
    0,
    entries.findIndex((e) => e.key === initialTab),
  );
  const [section, setSection] = useState(initialIndex);

  return (
    <div className="flex flex-col gap-4">
      <TabBar
        sections={entries.map((e) => e.label)}
        active={section}
        onChange={(i) => {
          const href = entries[i]?.href;
          if (href) router.push(href);
          else setSection(i);
        }}
      />
      {panels[entries[section]?.key ?? "movimientos"]}
    </div>
  );
}
