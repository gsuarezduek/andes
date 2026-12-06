import {
  formatDayKey,
  METRIC_DEFINITIONS,
  minutesOrDash,
  type DurationSummary,
  percentOrDash,
  type WhatsAppMetrics,
} from "@/lib/whatsapp/metrics";
import { formatDateInput } from "@/lib/datetime";

/**
 * Resumen de WhatsApp: los mismos números y el mismo texto en
 * /whatsapp/metricas y en Reportes (los dos salen de `getWhatsAppMetrics`).
 */


function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "bad" }) {
  return (
    <div className="rounded-xl border border-foreground/10 p-3">
      <p className="text-xs text-foreground/60">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone === "bad" ? "text-red-600 dark:text-red-400" : ""}`}>
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-foreground/60">{hint}</p> : null}
    </div>
  );
}

const responseHint = (d: DurationSummary) =>
  d.count === 0 ? "sin respuestas" : `promedio ${minutesOrDash(d.average)} · ${d.count} contacto${d.count === 1 ? "" : "s"}`;

export function WhatsAppMetricsTiles({ metrics, dayCount }: { metrics: WhatsAppMetrics; dayCount: number }) {
  const { total } = metrics;
  const perDay = dayCount > 0 ? total.chats / dayCount : 0;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile
        label="Chats"
        value={String(total.chats)}
        hint={`${perDay.toLocaleString("es-AR", { maximumFractionDigits: perDay < 1 ? 2 : 1 })} por día`}
      />
      <Tile
        label="Consultas de alquiler"
        value={String(total.inquiries)}
        hint={`${total.open} abiertas · ${total.lost} perdidas`}
      />
      <Tile
        label="Conversión"
        value={percentOrDash(total.wonPercent)}
        hint={`${total.won} de ${total.inquiries} consultas terminan en reserva`}
      />
      <Tile
        label="Sin responder"
        value={String(total.unanswered)}
        hint={`de ${total.contacts} contactos`}
        tone={total.unanswered > 0 ? "bad" : undefined}
      />
      <Tile
        label="1.ª respuesta (mediana)"
        value={minutesOrDash(total.firstResponse.median)}
        hint={responseHint(total.firstResponse)}
      />
      <Tile label="1.ª respuesta del bot" value={minutesOrDash(total.botResponse.median)} hint={responseHint(total.botResponse)} />
      <Tile
        label="1.ª respuesta de una persona"
        value={minutesOrDash(total.personResponse.median)}
        hint={responseHint(total.personResponse)}
      />
    </div>
  );
}

/** Aviso cuando el período empieza antes de que hubiera consultas etiquetadas. */
export function TrackedSinceNote({ metrics }: { metrics: WhatsAppMetrics }) {
  if (!metrics.partiallyTracked) return null;
  return (
    <p className="text-xs text-amber-700 dark:text-amber-400">
      Consultas y conversión cuentan desde el {formatDayKey(formatDateInput(metrics.trackedSince))}: antes no había
      etiquetas de la IA.
    </p>
  );
}

export function WhatsAppMetricDefinitions() {
  return (
    <dl className="flex flex-col gap-1 text-xs text-foreground/60">
      {METRIC_DEFINITIONS.map((d) => (
        <div key={d.term}>
          <dt className="inline font-medium text-foreground/80">{d.term}: </dt>
          <dd className="inline">{d.text}</dd>
        </div>
      ))}
    </dl>
  );
}
