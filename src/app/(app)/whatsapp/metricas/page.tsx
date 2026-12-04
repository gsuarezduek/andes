import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { ButtonLink } from "@/components/ui/button";
import { getWhatsAppMetrics } from "@/lib/whatsapp/metrics-queries";
import { NEW_CONTACT_HOURS, SOURCE_KEYS, type SourceKey } from "@/lib/whatsapp/metrics";
import { formatMinutes } from "@/lib/whatsapp/triage";
import { DailyBars } from "./daily-bars";

export const metadata: Metadata = { title: "Métricas de WhatsApp — Andes" };

const RANGES = [7, 30, 90];

const minutesOrDash = (m: number | null) => (m === null ? "—" : formatMinutes(m));
const percentOrDash = (p: number | null) => (p === null ? "—" : `${p}%`);

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-foreground/10 p-4">
      <p className="text-sm text-foreground/60">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-xs text-foreground/60">{hint}</p> : null}
    </div>
  );
}

const SECTION = "flex flex-col gap-3 rounded-xl border border-foreground/10 p-4";

export default async function WhatsAppMetricsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; source?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const days = RANGES.find((r) => String(r) === params.days) ?? 30;
  const source = SOURCE_KEYS.find((s) => s.value === params.source)?.value ?? null;
  const { total, chatsByDay, lostReasons, bySource } = await getWhatsAppMetrics(days, source);

  const href = (nextDays: number, nextSource: SourceKey | null) => {
    const query = new URLSearchParams({ days: String(nextDays), ...(nextSource ? { source: nextSource } : {}) });
    return `/whatsapp/metricas?${query}`;
  };
  const chip = (on: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
      on ? "bg-foreground text-background" : "text-foreground/60 hover:bg-foreground/5"
    }`;
  const perDay = chatsByDay.reduce((sum, d) => sum + d.count, 0) / days;
  const stillOpen = total.inquiries - total.won - total.lost;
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
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <Link key={r} href={href(r, source)} className={chip(r === days)}>
              {r} días
            </Link>
          ))}
        </div>
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <Link href={href(days, null)} className={chip(source === null)}>
            Todos los canales
          </Link>
          {SOURCE_KEYS.map((s) => (
            <Link key={s.value} href={href(days, s.value)} className={chip(source === s.value)}>
              {s.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="Chats por día"
          value={perDay.toLocaleString("es-AR", { maximumFractionDigits: 1 })}
          hint={`${total.chats} cliente${total.chats === 1 ? "" : "s"} en ${days} días`}
        />
        <Tile
          label="Primera respuesta"
          value={minutesOrDash(total.firstResponse)}
          hint={`Promedio. De una persona: ${minutesOrDash(total.firstPersonResponse)}. Sin responder: ${total.unanswered} de ${total.contacts}`}
        />
        <Tile label="Consultas de alquiler" value={String(total.inquiries)} hint={`${stillOpen} abiertas, ${total.lost} perdidas`} />
        <Tile label="Terminan en reserva" value={percentOrDash(total.wonPercent)} hint={`${total.won} de ${total.inquiries} consultas`} />
      </div>

      <section className={SECTION}>
        <h2 className="font-semibold">Chats con mensajes del cliente, por día</h2>
        <DailyBars data={chatsByDay} unit="chats" />
      </section>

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
            <table className="w-full min-w-[30rem] text-sm tabular-nums">
              <thead className="text-foreground/60">
                <tr className="border-b border-foreground/10 text-right">
                  <th className="py-2 text-left font-medium">Canal</th>
                  <th className="py-2 font-medium">Chats</th>
                  <th className="py-2 font-medium">1.ª respuesta</th>
                  <th className="py-2 font-medium">Consultas</th>
                  <th className="py-2 font-medium">Reservas</th>
                  <th className="py-2 font-medium">%</th>
                </tr>
              </thead>
              <tbody>
                {bySource.map((s) => (
                  <tr key={s.value} className="border-b border-foreground/5 text-right last:border-0">
                    <td className="py-2 text-left font-medium">{s.label}</td>
                    <td className="py-2">{s.chats}</td>
                    <td className="py-2">{minutesOrDash(s.firstResponse)}</td>
                    <td className="py-2">{s.inquiries}</td>
                    <td className="py-2">{s.won}</td>
                    <td className="py-2">{percentOrDash(s.wonPercent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <div className="flex flex-col gap-1 text-xs text-foreground/60">
        <p>
          La primera respuesta se mide en horario de atención, desde que el cliente escribe después de {NEW_CONTACT_HOURS} h
          de silencio. No cuenta postulaciones, proveedores ni mensajes de cortesía.
        </p>
        <p>
          El porcentaje de reservas es sobre las consultas abiertas en el período: las más nuevas todavía pueden cerrarse.
        </p>
        <p>El canal sale de los anuncios de Meta o de lo que cuenta el cliente. Sin ese dato, figura como directo.</p>
      </div>
    </div>
  );
}
