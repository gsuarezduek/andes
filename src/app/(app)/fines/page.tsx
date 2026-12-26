import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { FineForm } from "@/components/fines/fine-form";
import { FineRow } from "@/components/fines/fine-row";
import { MonthlyReview, type ReviewRowView } from "@/components/fines/monthly-review";
import { formatDateInput, formatDateTime } from "@/lib/datetime";
import { FINE_JURISDICTIONS } from "@/lib/traffic-fines/jurisdictions";
import { getFines, getFleetPlates, getMonthlyReview } from "@/lib/traffic-fines/server";
import { toFineItem } from "@/lib/traffic-fines/present";
import { monthKeyOf, monthLabel } from "@/lib/traffic-fines/status";

export const metadata: Metadata = { title: "Multas — Andes" };

export default async function FinesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const isAdmin = hasAdminAccess(user.role);
  const showAll = (await searchParams).show === "all";
  const monthKey = monthKeyOf(formatDateInput(new Date()));

  const [fines, review, plates] = await Promise.all([
    getFines(showAll ? {} : { status: { in: ["pending", "notified", "disputed"] } }),
    getMonthlyReview(monthKey),
    getFleetPlates(),
  ]);

  const rows: ReviewRowView[] = review.map((r) => {
    const j = FINE_JURISDICTIONS.find((x) => x.key === r.key)!;
    return {
      key: r.key,
      label: r.label,
      mode: j.mode,
      url: j.url ?? null,
      hint: j.hint,
      check: r.check && {
        state: r.check.state,
        source: r.check.source,
        foundCount: r.check.foundCount,
        detail: r.check.detail,
        error: r.check.error,
        checkedByName: r.check.checkedByName,
        whenLabel: formatDateTime(r.check.finishedAt ?? r.check.startedAt),
      },
    };
  });

  const tab = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-foreground text-background" : "text-foreground/60 hover:bg-foreground/5"}`}
    >
      {label}
    </Link>
  );

  return (
    <div className="flex flex-col gap-5">
      <FleetTabs active="fines" />

      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Multas</h1>
          <HelpTip>
            Multas de tránsito de la flota en Mendoza. Cada una se asigna sola a la reserva que tenía el auto en ese momento.
          </HelpTip>
        </div>
      </div>

      <MonthlyReview monthLabel={monthLabel(monthKey)} rows={rows} plates={plates} isAdmin={isAdmin} />

      <FineForm vehicles={plates.map((p) => ({ id: p.id, label: p.label }))} />

      <div className="flex w-fit gap-1 rounded-lg border border-foreground/15 p-1">
        {tab("/fines", "Por resolver", !showAll)}
        {tab("/fines?show=all", "Todas", showAll)}
      </div>

      {fines.length === 0 ? (
        <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
          {showAll ? "Todavía no hay multas cargadas." : "No hay multas por resolver."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {fines.map((f) => (
            <FineRow key={f.id} fine={toFineItem(f)} isAdmin={isAdmin} />
          ))}
        </ul>
      )}
    </div>
  );
}
