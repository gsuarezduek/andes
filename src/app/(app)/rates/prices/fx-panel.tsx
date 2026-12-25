"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatArs } from "@/lib/contract";
import { APP_TIME_ZONE } from "@/lib/datetime";
import { FX_SOURCE_LABELS, type FxSource } from "@/lib/usd-pricing/fx";
import { refreshFxAction, setAutoFxAction, setManualFxAction } from "./actions";

export type FxPanelProps = {
  mode: "auto" | "manual";
  rate: number | null;
  source: FxSource | null;
  since: string | null;
  autoRate: number | null;
  autoSource: FxSource | null;
  manualSetByName: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
};

const when = new Intl.DateTimeFormat("es-AR", {
  timeZone: APP_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const fmt = (iso: string | null) => (iso ? when.format(new Date(iso)) : null);

/** Dólar de precios (v267): blue de venta automático, o fijado a mano. */
export function FxPanel(props: FxPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  function run(action: () => Promise<{ error?: string; rate?: number }>, ok: (r: { rate?: number }) => string) {
    setMessage(null);
    start(async () => {
      const res = await action();
      if (res.error) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "ok", text: ok(res) });
        setEditing(false);
        setValue("");
      }
      router.refresh();
    });
  }

  const manual = props.mode === "manual";

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-foreground/10 bg-foreground/[0.02] p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">Dólar de precios</h2>
          <HelpTip>
            <span>Solo pasa a pesos los precios en USD de la web: el dólar de Caja es otro.</span>
            <span>En automático es el blue de venta y se consulta cada hora. Si la consulta falla, se sigue usando el último valor.</span>
          </HelpTip>
        </div>
      </div>

      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-bold tabular-nums">{props.rate != null ? formatArs(props.rate) : "—"}</span>
        <span className="text-foreground/70">
          {props.rate == null
            ? "Todavía no hay un valor: tocá «Actualizar ahora»."
            : manual
              ? `fijado a mano${props.manualSetByName ? ` por ${props.manualSetByName}` : ""}${props.since ? ` el ${fmt(props.since)}` : ""}`
              : `blue de venta · ${props.source ? FX_SOURCE_LABELS[props.source] : ""}${props.since ? ` · desde el ${fmt(props.since)}` : ""}`}
        </span>
      </p>

      {manual && props.autoRate != null && (
        <p className="text-xs text-foreground/60">
          El blue de la API está en {formatArs(props.autoRate)}
          {props.autoSource ? ` (${FX_SOURCE_LABELS[props.autoSource]})` : ""}.
        </p>
      )}
      {!manual && props.lastCheckedAt && (
        <p className="text-xs text-foreground/50">Última consulta: {fmt(props.lastCheckedAt)}.</p>
      )}
      {props.lastError && (
        <p className="text-xs text-red-700 dark:text-red-400">
          La última consulta falló ({props.lastError}).
        </p>
      )}

      {editing && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => setManualFxAction(value), () => "Listo: el dólar queda fijo hasta volver a automático.");
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-foreground/70">Pesos por 1 USD</span>
            <input
              autoFocus
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={props.rate != null ? String(Math.round(props.rate)) : "1705"}
              className="h-11 w-36 rounded-lg border border-foreground/15 bg-transparent px-3 text-base tabular-nums outline-none focus:border-foreground/40"
            />
          </label>
          <button
            type="submit"
            disabled={pending || value.trim() === ""}
            className="h-11 rounded-lg bg-foreground px-4 font-semibold text-background disabled:opacity-50"
          >
            {pending ? "Guardando…" : "Fijar"}
          </button>
          <button type="button" onClick={() => setEditing(false)} className="h-11 rounded-lg px-3 font-medium">
            Cancelar
          </button>
        </form>
      )}

      {message && (
        <p className={message.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
          {message.text}
        </p>
      )}

      {!editing && (
        <div className="flex flex-wrap gap-2 pt-1">
          {!manual && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(refreshFxAction, (r) => (r.rate != null ? `Blue de venta: ${formatArs(r.rate)}.` : "Actualizado."))}
              className="rounded-lg border border-foreground/15 px-4 py-2 font-medium disabled:opacity-50"
            >
              {pending ? "Consultando…" : "Actualizar ahora"}
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => setEditing(true)}
            className="rounded-lg border border-foreground/15 px-4 py-2 font-medium disabled:opacity-50"
          >
            {manual ? "Cambiar el valor" : "Fijar a mano"}
          </button>
          {manual && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(setAutoFxAction, () => "Listo: vuelve al blue automático.")}
              className="rounded-lg border border-foreground/15 px-4 py-2 font-medium disabled:opacity-50"
            >
              {pending ? "Cambiando…" : "Volver a automático"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
