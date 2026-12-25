import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { formatArs } from "@/lib/contract";
import { APP_TIME_ZONE, formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { dayPrice, type RatesInput } from "@/lib/web-rates";
import {
  CATEGORY_LABELS,
  PRICE_CATEGORIES,
  addDaysKey,
  coverageWarnings,
  dayPriceArs,
  type CoverageWarning,
} from "@/lib/usd-pricing/core";
import { getUsdPricingData, toCalendar } from "@/lib/usd-pricing/server";
import { publishedInputs } from "@/lib/usd-pricing/publish";
import { getPricingPublishState, planFor } from "@/lib/usd-pricing/publish-server";
import { RatesTabs } from "../rates-tabs";
import { FxPanel } from "./fx-panel";
import { ModelPrices } from "./model-prices";
import { CalendarPanel } from "./calendar-panel";
import { PublishPanel } from "./publish-panel";
import { WebFxPanel } from "./web-fx-panel";
import { CATEGORY_CELL, CATEGORY_SWATCH } from "./category-style";

export const metadata: Metadata = { title: "Precios en USD — Andes" };

const DAYS = 30;

const weekday = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short" });
const editWhen = new Intl.DateTimeFormat("es-AR", {
  timeZone: APP_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function dayMonth(key: string): string {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

const plain = (n: number | null) => (n == null ? "—" : n.toLocaleString("es-AR", { maximumFractionDigits: 0 }));

function warningText(w: CoverageWarning): string {
  switch (w.kind) {
    case "missingYear":
      return `${w.year} no tiene calendario y la web ya deja reservar esas fechas: cargá sus meses de temporada alta.`;
    case "noSpecialDays":
      return `${w.year} no tiene fines de semana largos cargados.`;
    case "missingPrices":
      return `Faltan precios de ${w.models.join(", ")}.`;
  }
}

/**
 * Vehículos → Tarifas → Precios en USD (v267): los cuatro precios en dólares
 * de cada modelo, el dólar de precios y el calendario de temporadas, con la
 * vista previa contra lo que cobra hoy la web. «Publicar en la web» (v268) los
 * lleva a VikRentCar. Cualquier usuario puede cambiarlos.
 */
export default async function UsdPricesPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  await requireUser();
  const { from } = await searchParams;
  const now = new Date();
  const todayKey = formatDateInput(now);
  const startKey = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : todayKey;
  const data = await getUsdPricingData();
  const calendar = toCalendar(data);
  const rate = data.fx.rate;
  const warnings = coverageWarnings(todayKey, calendar, data.models);
  const inputs = publishedInputs(data.models, data.years, data.specialDays);
  const [publish, plan] = await Promise.all([
    getPricingPublishState(inputs),
    rate != null ? planFor(inputs, rate, data.web, now) : Promise.resolve(null),
  ]);

  const webInput: RatesInput = {
    seasonRows: data.web.seasonRows,
    longRentalTiers: data.web.longRentalTiers,
    now,
  };
  const webModels = new Map(data.web.models.map((m) => [m.wpCarId, m]));
  const columns = Array.from({ length: DAYS }, (_, i) => addDaysKey(startKey, i));

  const nav = (key: string, label: string) => (
    <Link
      href={key === todayKey ? "/rates/prices" : `/rates/prices?from=${key}`}
      className="rounded-md border border-foreground/15 px-3 py-1.5 text-sm font-medium hover:bg-foreground/5"
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <FleetTabs active="rates" />
      <RatesTabs active="prices" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Precios en USD</h1>
          <HelpTip>
            <span>
              El precio de 1 día de cada modelo en dólares, en temporada alta y baja, y los fines de semana largos.
            </span>
            <span>En pesos se pasa con el dólar de precios y se redondea a $1.000.</span>
            <span>
              Los cambios llegan a la web recién al tocar <strong>Publicar en la web</strong>: abajo se ve cómo quedaría
              comparado con lo que cobra hoy.
            </span>
          </HelpTip>
        </div>
      </div>

      {warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-300">
          {warnings.map((w) => (
            <li key={`${w.kind}-${"year" in w ? w.year : "models"}`}>{warningText(w)}</li>
          ))}
        </ul>
      )}

      <FxPanel
        mode={data.fx.mode}
        rate={data.fx.rate}
        source={data.fx.source}
        since={data.fx.since?.toISOString() ?? null}
        autoRate={data.fx.autoRate}
        autoSource={data.fx.autoSource}
        manualSetByName={data.fx.manualSetByName}
        lastCheckedAt={data.fx.lastCheckedAt?.toISOString() ?? null}
        lastError={data.fx.lastError}
      />

      <PublishPanel
        status={publish.status}
        enabled={publish.enabled}
        publishedRate={publish.rate}
        publishedAt={publish.publishedAt?.toISOString() ?? null}
        publishedByName={publish.publishedByName}
        lastError={publish.lastError}
        lastSummary={publish.lastSummary}
        hasSnapshot={publish.hasSnapshot}
        snapshotAt={publish.snapshotAt?.toISOString() ?? null}
        unpublishedChanges={publish.unpublishedChanges}
        plan={
          plan
            ? { seasons: plan.seasons.length, cars: plan.cars.map((c) => c.name), skipped: plan.skipped.map(({ name, reason }) => ({ name, reason })) }
            : null
        }
        currentRate={rate}
      />

      <WebFxPanel
        sentRate={publish.webFx.sent?.rate ?? null}
        sentNotice={publish.webFx.sent?.noticeEnabled ?? false}
        sentAt={publish.webFx.sentAt?.toISOString() ?? null}
        error={publish.webFx.error}
        outdated={publish.webFx.outdated}
        noticeEnabled={publish.webFx.noticeEnabled}
        noticeDays={publish.webFx.noticeDays}
        published={publish.enabled}
      />

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Precio de 1 día por modelo</h2>
        {data.models.length === 0 ? (
          <p className="text-sm text-foreground/60">No hay autos propios vinculados a un modelo de la web.</p>
        ) : (
          <ModelPrices
            rate={rate}
            rows={data.models.map((m) => {
              const web = webModels.get(m.wpCarId);
              return {
                wpCarId: m.wpCarId,
                name: m.name,
                units: m.units,
                prices: m.prices,
                webBase: web?.webRates.find(([d]) => d === 1)?.[1] ?? null,
                updatedByName: m.updatedByName,
                updatedAt: m.updatedAt?.toISOString() ?? null,
              };
            })}
          />
        )}
      </section>

      <CalendarPanel
        years={data.years.map((y) => ({ year: y.year, highMonths: y.highMonths }))}
        specialDays={data.specialDays}
        todayKey={todayKey}
      />

      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Cómo quedaría la web</h2>
          <HelpTip>
            Precio de 1 día en pesos con los precios en USD. Debajo, en gris, lo que cobra hoy la web ese día (según las
            temporadas que trae el sync).
          </HelpTip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {nav(addDaysKey(startKey, -DAYS), "‹ Anteriores")}
          {startKey !== todayKey && nav(todayKey, "Hoy")}
          {nav(addDaysKey(startKey, DAYS), "Siguientes ›")}
          <span className="text-sm text-foreground/60">
            {dayMonth(startKey)} al {dayMonth(columns[columns.length - 1])}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-foreground/70">
          {PRICE_CATEGORIES.map((c) => (
            <span key={c} className="flex items-center gap-1.5">
              <span className={`inline-block size-3 rounded-sm ${CATEGORY_SWATCH[c]}`} aria-hidden />
              {CATEGORY_LABELS[c]}
            </span>
          ))}
        </div>
        {data.models.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-foreground/10">
            <table className="border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 min-w-28 border-b border-foreground/10 bg-background px-2 py-1.5 text-left font-semibold">
                    Modelo
                  </th>
                  {columns.map((key) => {
                    const special = calendar.specialDays.has(key);
                    return (
                      <th
                        key={key}
                        className="min-w-16 border-b border-l border-foreground/10 px-1 py-1 text-center font-medium"
                      >
                        <span className="block capitalize text-foreground/60">
                          {weekday.format(new Date(`${key}T12:00:00Z`)).replace(".", "")}
                        </span>
                        <span className="block">{dayMonth(key)}</span>
                        {special && <span className="block text-[10px] font-semibold text-orange-700 dark:text-orange-300">largo</span>}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {data.models.map((m) => {
                  const web = webModels.get(m.wpCarId);
                  return (
                    <tr key={m.wpCarId}>
                      <th
                        scope="row"
                        className="sticky left-0 z-10 max-w-36 border-b border-foreground/10 bg-background px-2 py-1.5 text-left font-medium"
                      >
                        <span className="line-clamp-2">{m.name}</span>
                      </th>
                      {columns.map((key) => {
                        const next = dayPriceArs(m.prices, key, calendar, rate);
                        const today = web ? dayPrice(web, mendozaWallTimeToUtc(`${key}T00:00`), webInput) : null;
                        const diff = next.ars != null && today != null ? next.ars - today : null;
                        return (
                          <td
                            key={key}
                            title={
                              next.category
                                ? `${CATEGORY_LABELS[next.category]}${next.usd != null ? ` · US$ ${next.usd}` : ""}`
                                : "Sin calendario"
                            }
                            className={`border-b border-l border-foreground/10 px-1 py-1.5 text-center tabular-nums ${
                              next.category ? CATEGORY_CELL[next.category] : ""
                            }`}
                          >
                            <span className="block font-semibold">{plain(next.ars)}</span>
                            <span className="block text-[10px] text-foreground/50">{plain(today)}</span>
                            {diff != null && diff !== 0 && (
                              <span
                                className={`block text-[10px] font-medium ${
                                  diff > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"
                                }`}
                              >
                                {diff > 0 ? "+" : "−"}
                                {Math.round((Math.abs(diff) / today!) * 100)} %
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rate == null && (
          <p className="text-sm text-amber-700 dark:text-amber-400">Sin dólar de precios todavía: no se pueden calcular los pesos.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Historial</h2>
        {data.edits.length === 0 ? (
          <p className="text-sm text-foreground/60">Sin cambios todavía.</p>
        ) : (
          <ul className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 text-sm">
            {data.edits.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 px-3 py-2">
                <span>{e.summary}</span>
                <span className="text-xs text-foreground/50">
                  {e.authorName} · {editWhen.format(e.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-foreground/50">
        Referencia: {rate != null ? `1 USD = ${formatArs(rate)}` : "sin dólar"} · los pesos se redondean a $1.000.
      </p>
    </div>
  );
}
