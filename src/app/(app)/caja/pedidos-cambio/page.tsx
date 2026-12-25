import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { CajaSectionNav } from "@/components/cash/caja-section-nav";
import { ChangeRequestsSection } from "@/components/cash/change-requests-section";
import {
  CHANGE_REQUEST_HISTORY_LIMIT,
  getCashChangeRequests,
  type ChangeRequestHistoryStatus,
} from "@/lib/cash";

export const metadata: Metadata = { title: "Historial de pedidos de cambio — Caja — Andes" };

const TABS: { key: string; label: string; statuses: ChangeRequestHistoryStatus[] }[] = [
  { key: "all", label: "Todos", statuses: ["approved", "rejected", "cancelled"] },
  { key: "approved", label: "Aprobados", statuses: ["approved"] },
  { key: "rejected", label: "Rechazados", statuses: ["rejected"] },
  { key: "cancelled", label: "Retirados", statuses: ["cancelled"] },
];

/**
 * Historial de pedidos de cambio de empleados sobre ingresos y egresos
 * (v224): los ya resueltos, con qué se pidió, quién lo pidió y quién lo
 * aprobó o rechazó (y por qué). Los pendientes siguen en Caja → Pendientes.
 * Admin, como quien aprueba.
 */
export default async function ChangeRequestHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireAdmin();
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);
  const params = await searchParams;
  const tab = TABS.find((t) => t.key === params.status) ?? TABS[0];
  const items = await getCashChangeRequests({ history: tab.statuses }, canSeeFinanceOnly);

  return (
    <div className="flex flex-col gap-5">
      <CajaSectionNav active="pendientes" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Historial de pedidos de cambio</h1>
          <HelpTip>
            Los cambios y eliminaciones que pidieron los empleados y ya se resolvieron: qué pidieron, quién lo aprobó o
            rechazó y cuándo. Los pendientes están en{" "}
            <Link href="/caja?tab=pendientes" className="text-indigo-600 hover:underline dark:text-indigo-400">
            Pendientes
            </Link>
            .
          </HelpTip>
        </div>
      </div>

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "all" ? "/caja/pedidos-cambio" : `/caja/pedidos-cambio?status=${t.key}`}
            aria-current={t.key === tab.key ? "page" : undefined}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              t.key === tab.key
                ? "bg-foreground text-background"
                : "border border-foreground/15 text-foreground/60 hover:border-foreground/30"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {items.length === 0 ? (
        <p className="rounded-xl border border-foreground/10 px-4 py-10 text-center text-sm text-foreground/60">
          No hay pedidos {tab.key === "all" ? "resueltos" : tab.label.toLowerCase()} todavía.
        </p>
      ) : (
        <>
          <ChangeRequestsSection items={items} mode="history" />
          {items.length >= CHANGE_REQUEST_HISTORY_LIMIT && (
            <p className="text-center text-xs text-foreground/50">
              Se muestran los últimos {CHANGE_REQUEST_HISTORY_LIMIT}.
            </p>
          )}
        </>
      )}
    </div>
  );
}
