import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { ButtonLink } from "@/components/ui/button";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { parseReportPeriod, REPORT_PERIOD_OPTIONS, resolveReportPeriod } from "@/lib/reports";
import { getWhatsAppMetrics } from "@/lib/whatsapp/metrics-queries";
import { lastDays, minutesOrDash, percentOrDash, SOURCE_KEYS, type SourceKey } from "@/lib/whatsapp/metrics";
import {
  TrackedSinceNote,
  WhatsAppMetricDefinitions,
  WhatsAppMetricsTiles,
} from "@/components/whatsapp/metrics-summary";
import { WhatsAppMonthTable } from "@/components/whatsapp/metrics-month-table";
import { DailyBars } from "./daily-bars";

export const metadata: Metadata = { title: "Métricas de WhatsApp — Andes" };

/** Últimos N días, más los mismos períodos que Reportes (con el mismo `?period=`). */
const DAY_RANGES = [7, 30, 90];
const DEFAULT_PERIOD = "30d";

function periodOptions(selected: string) {
  return [
    ...DAY_RANGES.map((d) => ({ param: `${d}d`, label: `${d} días` })),
    // Reportes ofrece también 24 meses: aparece solo si se llega desde ahí.
    ...REPORT_PERIOD_OPTIONS.filter((o) => o.param !== "24" || o.param === selected).map((o) => ({
      param: o.param,
      label: o.label.replace("Últimos ", ""),
    })),
  ];
}

function resolvePeriod(param: string, now: Date) {
  const days = DAY_RANGES.find((d) => `${d}d` === param);
  if (days) return { start: mendozaWallTimeToUtc(`${lastDays(days, now)[0]}T00:00`), end: now };
  const { start, end } = resolveReportPeriod(parseReportPeriod(param), now);
  return { start, end };
}

const SECTION = "flex flex-col gap-3 rounded-xl border border-foreground/10 p-4";

export default async function WhatsAppMetricsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; days?: string; source?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  // `?days=` es el formato de antes (v150): sigue andando.
  const requested = params.period ?? (params.days ? `${params.days}d` : DEFAULT_PERIOD);
  const options = periodOptions(requested);
  const period = options.some((o) => o.param === requested) ? requested : DEFAULT_PERIOD;
  const source = SOURCE_KEYS.find((s) => s.value === params.source)?.value ?? null;
  const metrics = await getWhatsAppMetrics(resolvePeriod(period, new Date()), source);
  const { total, chatsByDay, byMonth, lostReasons, bySource } = metrics;

  const href = (nextPeriod: string, nextSource: SourceKey | null) => {
    const query = new URLSearchParams({ period: nextPeriod, ...(nextSource ? { source: nextSource } : {}) });
    return `/whatsapp/metricas?${query}`;
  };
  const chip = (on: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
      on ? "bg-foreground text-background" : "text-foreground/60 hover:bg-foreground/5"
    }`;
  const maxLost = Math.max(1, ...lostReasons.map((r) => r.count));

  return (
    <div className="flex flex-col gap-5">
      <div>
        <ButtonLink href="/whatsapp" variant="secondary" className="mb-2 h-9 whitespace-nowrap px-3 text-xs">
          ← Conversaciones
        </ButtonLink>
        <h1 className="text-2xl font-bold tracking-tight">Métricas de WhatsApp</h1>
      </div>

      <div className="flex flex-col gap-2">
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {options.map((o) => (
            <Link key={o.param} href={href(o.param, source)} className={chip(o.param === period)}>
              {o.label}
            </Link>
          ))}
        </div>
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href={href(period, null)} className={chip(source === null)}>
            Todos los canales
          </Link>
          {SOURCE_KEYS.map((s) => (
            <Link key={s.value} href={href(period, s.value)} className={chip(source === s.value)}>
              {s.label}
            </Link>
          ))}
        </div>
      </div>

      <WhatsAppMetricsTiles metrics={metrics} dayCount={chatsByDay.length} />
      <TrackedSinceNote metrics={metrics} />

      <section className={SECTION}>
        <h2 className="font-semibold">Chats con mensajes del cliente, por día</h2>
        <DailyBars data={chatsByDay} unit="chats" />
      </section>

      {byMonth.length > 1 ? (
        <section className={SECTION}>
          <h2 className="font-semibold">Por mes</h2>
          <WhatsAppMonthTable data={byMonth} />
        </section>
      ) : null}

      <section className={SECTION}>
        <h2 className="font-semibold">Por qué se pierden</h2>
        {lostReasons.length === 0 ? (
          <p className="text-sm text-foreground/60">No hay consultas marcadas como perdidas en este período.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {lostReasons.map((r) => (
              <li key={r.label} className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3">
                <span>{r.label}</span>
                <span className="flex items-center gap-2">
                  <span
                    className="h-4 rounded-r"
                    style={{ width: `${(r.count / maxLost) * 85}%`, background: "var(--chart-cat-1)" }}
                    aria-hidden
                  />
                  <span className="font-medium tabular-nums">{r.count}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {source === null ? (
        <section className={SECTION}>
          <h2 className="font-semibold">Por canal de origen</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm tabular-nums">
              <thead className="text-foreground/60">
                <tr className="border-b border-foreground/10 text-right">
                  <th className="py-2 text-left font-medium">Canal</th>
                  <th className="py-2 font-medium">Chats</th>
                  <th className="py-2 font-medium">1.ª resp. (mediana)</th>
                  <th className="py-2 font-medium">Consultas</th>
                  <th className="py-2 font-medium">Reservas</th>
                  <th className="py-2 font-medium">Conversión</th>
                </tr>
              </thead>
              <tbody>
                {bySource.map((s) => (
                  <tr key={s.value} className="border-b border-foreground/5 text-right last:border-0">
                    <td className="py-2 text-left font-medium">{s.label}</td>
                    <td className="py-2">{s.chats}</td>
                    <td className="py-2">{minutesOrDash(s.firstResponse.median)}</td>
                    <td className="py-2">{s.inquiries}</td>
                    <td className="py-2">{s.won}</td>
                    <td className="py-2">{percentOrDash(s.wonPercent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-foreground/60">
            El canal sale de los anuncios de Meta o de lo que cuenta el cliente. Sin ese dato, figura como directo.
          </p>
        </section>
      ) : null}

      <WhatsAppMetricDefinitions />
      {total.open > 0 ? (
        <p className="-mt-3 text-xs text-foreground/60">
          Las consultas más nuevas todavía pueden terminar en reserva: la conversión del período puede subir.
        </p>
      ) : null}
    </div>
  );
}
