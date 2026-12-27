import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import { planWebRateRule } from "@/lib/web-rate-rule";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { getWebRatesData } from "@/lib/web-rates-data";
import { formatDateInput, formatDateTime, mendozaWallTimeToUtc } from "@/lib/datetime";
import { seasonDateRange } from "@/lib/sync/rates";
import { formatLongRentalTiers } from "@/lib/long-rental-discount";
import { RatesGrid } from "./rates-grid";
import { WebRulePanel, type RulePreviewModel } from "./web-rule-panel";
import { RatesTabs } from "./rates-tabs";

export const metadata: Metadata = { title: "Tarifas de la web — Andes" };

const DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function shiftKey(key: string, days: number): string {
  return formatDateInput(new Date(mendozaWallTimeToUtc(`${key}T00:00`).getTime() + days * DAY_MS));
}

function dayMonth(key: string): string {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

/**
 * Vehículos → Tarifas (v220): lo que cobra la web por cada modelo, día por día
 * y por cantidad de días. Desde v221, también la regla de alquiler largo en la web.
 */
export default async function RatesPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await requireUser();
  const { from } = await searchParams;
  const now = new Date();
  const todayKey = formatDateInput(now);
  const startKey = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : todayKey;
  const [data, settings] = await Promise.all([
    getWebRatesData(),
    prisma.conditionSettings.findUnique({
      where: { id: 1 },
      select: { webRatesFromRule: true, webRatesRuleSince: true, webRatesAppliedAt: true, webRatesError: true },
    }),
  ]);
  // Vista previa de la regla de alquiler largo en la tabla de la web (v221).
  const preview: RulePreviewModel[] = planWebRateRule(data.models, data.longRentalTiers).map((p) => {
    const sample = p.changes.filter((c) => [7, 15, 30].includes(c.days));
    return {
      wpCarId: p.wpCarId,
      name: data.models.find((m) => m.wpCarId === p.wpCarId)?.name ?? `Modelo #${p.wpCarId}`,
      count: p.changes.length,
      samples: sample.length > 0 ? sample : p.changes.slice(0, 3),
    };
  });
  const canRestore =
    hasAdminAccess(user.role) &&
    settings?.webRatesRuleSince != null &&
    (await prisma.webRateChange.count({ where: { kind: "rule", createdAt: { gte: settings.webRatesRuleSince } } })) > 0;

  const names = new Map(data.models.map((m) => [m.wpCarId, m.name]));
  const year = Number(todayKey.slice(0, 4));
  const seasons = [...data.seasonRows]
    .sort((a, b) => a.fromSeconds - b.fromSeconds)
    .map((s, i) => {
      const range = seasonDateRange({ from: s.fromSeconds, to: s.toSeconds }, s.year ?? year);
      const models = (s.carIds ?? []).map((id) => names.get(id)).filter((n): n is string => Boolean(n));
      return { key: i, range, year: s.year, percent: s.diffPercent, models };
    })
    .filter((s) => s.models.length > 0);
  const tiers = formatLongRentalTiers(data.longRentalTiers);

  const nav = (key: string, label: string) => (
    <Link
      href={key === todayKey ? "/rates" : `/rates?from=${key}`}
      className="rounded-md border border-foreground/15 px-3 py-1.5 text-sm font-medium hover:bg-foreground/5"
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <FleetTabs active="rates" />
      <RatesTabs active="web" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Tarifas de la web</h1>
          <HelpTip>
            <span>Lo que cobra la web por 1 día de cada modelo, con las temporadas.</span>
            <span>Tocá un precio para ver cuánto sale por más días desde esa fecha.</span>
            <span>
              El precio de 1 día y las temporadas se cambian en <strong>Precios en USD</strong> y llegan acá al
              publicarlos. No los cambies en VikRentCar: la próxima publicación lo pisa.
            </span>
          </HelpTip>
        </div>
        {data.syncedAt && (
          <p className="mt-1 text-xs text-foreground/50">Actualizado con la web: {formatDateTime(data.syncedAt)}</p>
        )}
      </div>

      {!data.hasWebTable && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-300">
          Todavía no llegó la tabla de precios por cantidad de días de la web (hace falta andes-sync 1.17.0). Mientras
          tanto, los totales por varios días son los que calcula Andes (1 día × días − alquiler largo), no los de la web.
        </p>
      )}

      <WebRulePanel
        isAdmin={hasAdminAccess(user.role)}
        enabled={settings?.webRatesFromRule ?? false}
        ruleText={tiers}
        hasWebTable={data.hasWebTable}
        appliedAt={settings?.webRatesAppliedAt?.toISOString() ?? null}
        error={settings?.webRatesError ?? null}
        canRestore={canRestore}
        preview={preview}
      />

      <div className="flex flex-wrap items-center gap-2">
        {nav(shiftKey(startKey, -DAYS), "‹ Anteriores")}
        {startKey !== todayKey && nav(todayKey, "Hoy")}
        {nav(shiftKey(startKey, DAYS), "Siguientes ›")}
        <span className="text-sm text-foreground/60">
          {dayMonth(startKey)} al {dayMonth(shiftKey(startKey, DAYS - 1))}
        </span>
      </div>

      {data.models.length === 0 ? (
        <p className="text-sm text-foreground/60">No hay autos propios vinculados a un modelo de la web.</p>
      ) : (
        <RatesGrid
          models={data.models}
          seasonRows={data.seasonRows}
          longRentalTiers={data.longRentalTiers}
          paymentDiscounts={data.paymentDiscounts}
          hasWebTable={data.hasWebTable}
          startKey={startKey}
          days={DAYS}
          nowIso={now.toISOString()}
        />
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Temporadas</h2>
        {seasons.length === 0 ? (
          <p className="text-sm text-foreground/60">La web no tiene temporadas con aumento cargadas.</p>
        ) : (
          <ul className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 text-sm">
            {seasons.map((s) => (
              <li key={s.key} className="flex flex-col gap-0.5 px-3 py-2">
                <span>
                  <strong>
                    {s.percent > 0 ? "+" : ""}
                    {s.percent.toLocaleString("es-AR")} %
                  </strong>{" "}
                  del {dayMonth(s.range.start)} al {dayMonth(s.range.end)}
                  <span className="text-foreground/50">{s.year == null ? " · todos los años" : ` · solo ${s.year}`}</span>
                </span>
                <span className="text-xs text-foreground/60">{s.models.join(", ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
