import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { getCompetitorOverview } from "@/lib/competitor-prices/alerts";
import { rangeLabel } from "@/lib/competitor-prices/alert-rules";
import { formatDateKey } from "@/lib/competitor-prices/manual";
import { heatTone, type HeatTone } from "@/lib/competitor-prices/overview";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "../nav";
import { TrendChart } from "./trend-chart";

export const metadata: Metadata = { title: "Panorama — Precios de la competencia — Andes" };

// Verde = más baratos, rojo = más caros (como el % de la tabla). El % va
// siempre escrito en la celda: el color nunca es lo único que lo dice.
const TONE_CLASS: Record<HeatTone, string> = {
  empty: "bg-transparent",
  even: "bg-foreground/[0.06]",
  cheaper: "bg-emerald-500/15",
  "cheaper-strong": "bg-emerald-500/35",
  pricier: "bg-red-500/15",
  "pricier-strong": "bg-red-500/35",
};

function signedPct(n: number): string {
  const r = Math.round(n);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r)}%`;
}

export default async function CompetitorOverviewPage() {
  await requireUser();
  const data = await getCompetitorOverview();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <FleetTabs active="competitors" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Panorama</h1>
          <HelpTip>
            Dónde estamos caros o baratos, cómo viene la competencia y qué fechas son de temporada alta.
          </HelpTip>
        </div>
      </div>

      <CompetitorPricesNav active="/competitor-prices/overview" />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Nosotros vs. la competencia</h2>
        <div className="overflow-x-auto rounded-xl border border-foreground/10">
          <table className="w-full border-separate border-spacing-0.5 p-1 text-sm">
            <thead>
              <tr className="text-left text-xs text-foreground/60">
                <th className="w-20 min-w-20 px-1.5 py-2 font-medium">Categoría</th>
                {data.columns.map((col) => (
                  <th
                    key={col.offsetDays}
                    className={`min-w-20 rounded-md px-1 py-2 text-center font-medium ${col.seasons.length ? "bg-amber-500/15" : ""}`}
                  >
                    <span className="block text-sm text-foreground">{rangeLabel(col.offsetDays)}</span>
                    <span className="block font-normal">retiro {formatDateKey(col.pickupKey, true)}</span>
                    {col.seasons.length ? (
                      <span className="block font-medium text-amber-800 dark:text-amber-300">
                        🎉 {col.seasons.join(" · ")}
                      </span>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.categories.map((cat) => (
                <tr key={cat.id}>
                  <td className="break-words px-1.5 py-2 text-xs font-medium sm:text-sm">{cat.label}</td>
                  {data.columns.map((col) => {
                    const cell = data.heatmap[cat.id]?.[col.offsetDays];
                    if (!cell) return <td key={col.offsetDays} />;
                    const tone = heatTone(cell.delta, data.diffThresholdPct);
                    const details = [
                      cell.delta != null ? `${signedPct(cell.delta)} vs. el promedio de la competencia` : "Sin precio para comparar",
                      `${cell.priced} con precio, ${cell.unavailable} sin disponibilidad`,
                      cell.occupancy ? `Nosotros: ${cell.occupancy.free} de ${cell.occupancy.total} libres (${cell.occupancy.pct}% ocupado)` : null,
                      cell.alerts ? `${cell.alerts} ${cell.alerts === 1 ? "alerta abierta" : "alertas abiertas"}` : null,
                      cell.stale ? `Algún precio tiene más de ${data.staleDays} días` : null,
                      cell.hasUsd ? "Hay precios en US$ que no entran en el %" : null,
                      col.seasons.length ? `Temporada alta: ${col.seasons.join(", ")}` : null,
                    ]
                      .filter(Boolean)
                      .join("\n");
                    return (
                      <td key={col.offsetDays} className={`rounded-md p-0 ${TONE_CLASS[tone]}`}>
                        <Link
                          href={`/competitor-prices?offset=${col.offsetDays}&focus=${cat.id}#cat-${cat.id}`}
                          title={details}
                          className="flex min-h-14 flex-col items-center justify-center rounded-md px-1 py-1.5 text-center hover:ring-2 hover:ring-foreground/20"
                        >
                          <span className={`tabular-nums ${cell.delta != null ? "font-semibold" : "text-foreground/30"}`}>
                            {cell.delta != null ? signedPct(cell.delta) : "—"}
                            {cell.alerts ? <span className={cell.hasNewAlert ? "" : "opacity-60"}> 🔔</span> : null}
                            {cell.stale ? <span className="text-amber-700 dark:text-amber-400"> ⏱</span> : null}
                          </span>
                          {cell.surveyed > 0 ? (
                            <span className="text-[11px] text-foreground/60">
                              {cell.priced} cotizan{cell.unavailable ? ` · ${cell.unavailable} sin disp.` : ""}
                            </span>
                          ) : null}
                          {cell.occupancy ? (
                            <span className="text-[11px] text-foreground/60">
                              {cell.occupancy.free}/{cell.occupancy.total} libres
                            </span>
                          ) : null}
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-foreground/60">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-emerald-500/35" /> más baratos
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-foreground/[0.06]" /> parejos (±5%)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-red-500/35" /> más caros
          </span>
          <span>Tono fuerte = {data.diffThresholdPct}% o más</span>
          <span>🔔 alerta abierta</span>
          <span>⏱ precio viejo</span>
          <span>🎉 temporada alta</span>
          <span>&quot;—&quot; = sin precio para comparar</span>
        </div>
        <p className="text-xs text-foreground/50">
          Tocá una celda para verla en la Comparación. Los períodos de temporada alta se editan en{" "}
          <Link href="/competitor-prices/alerts/settings#temporada" className="underline">
            Configurar alertas
          </Link>
          .
        </p>
      </section>

      <TrendChart
        categories={data.categories}
        offsets={data.columns.map((c) => c.offsetDays)}
        dates={data.trendDates}
        trend={data.trend}
      />
    </div>
  );
}
