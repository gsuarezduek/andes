"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatArs } from "@/lib/contract";
import { APP_TIME_ZONE } from "@/lib/datetime";
import { saveWebNoticeAction } from "./actions";

export type WebFxPanelProps = {
  /** Dólar que tiene la web (lo último que aceptó andes-sync). */
  sentRate: number | null;
  sentNotice: boolean;
  sentAt: string | null;
  error: string | null;
  outdated: boolean;
  noticeEnabled: boolean;
  noticeDays: number;
  /** Los precios en USD están publicados (sin eso el aviso no va). */
  published: boolean;
};

const when = new Intl.DateTimeFormat("es-AR", {
  timeZone: APP_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** El dólar de toda la web y el aviso de retiros lejanos (v273). */
export function WebFxPanel(props: WebFxPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [enabled, setEnabled] = useState(props.noticeEnabled);
  const [days, setDays] = useState(String(props.noticeDays));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty = enabled !== props.noticeEnabled || days.trim() !== String(props.noticeDays);

  function save() {
    setError(null);
    setSaved(false);
    start(async () => {
      const res = await saveWebNoticeAction(enabled, days);
      if (res.error) setError(res.error);
      else setSaved(true);
      router.refresh();
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 bg-foreground/[0.02] p-4 text-sm">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">Dólar de la web</h2>
          <HelpTip>
            El conversor de moneda, el PayPal en dólares y el paso de pago de la web usan este dólar.
            {props.published
              ? " Es el de la última publicación, así los precios en dólares se ven exactos."
              : " Hasta publicar los precios, es el dólar de precios de hoy."}
          </HelpTip>
        </div>
        {props.sentRate != null ? (
          <p>
            La web usa <strong>{formatArs(props.sentRate)}</strong>
            {props.sentAt ? ` (mandado el ${when.format(new Date(props.sentAt))})` : ""}.
            {props.sentNotice ? " El aviso está en la web." : ""}
          </p>
        ) : (
          <p className="text-foreground/70">Todavía no se mandó ningún dólar a la web.</p>
        )}
        {props.outdated && !props.error && (
          <p className="text-xs text-foreground/60">Hay un cambio para mandar: sale en el próximo sync (cada 15 minutos).</p>
        )}
        {props.error && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-red-800 dark:text-red-300">
            No se pudo mandar a la web: {props.error}. Se reintenta en cada sync.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-foreground/10 pt-3">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setEnabled(e.target.checked);
              setSaved(false);
            }}
            className="mt-1 size-4"
          />
          <span>
            Avisar en la web cuando el retiro es en más de{" "}
            <input
              type="text"
              inputMode="numeric"
              value={days}
              onChange={(e) => {
                setDays(e.target.value);
                setSaved(false);
              }}
              aria-label="Días"
              className="w-14 rounded-md border border-foreground/15 bg-background px-2 py-0.5 text-center"
            />{" "}
            días{" "}
            <HelpTip label="Qué dice el aviso">
              <span>
                «Reservás con más de {props.noticeDays} días de anticipación: el precio de este alquiler está fijado en dólares.
          Los pesos que ves usan el dólar de hoy{props.sentRate != null ? ` (${formatArs(props.sentRate)})` : ""} y el monto
          final en pesos depende de la cotización del día en que pagues el total.»
              </span>
              <span>Sale en la búsqueda, en la elección de extras y en el paso de pago, en español, inglés o portugués.</span>
              {!props.published && <span>Solo aparece con los precios en USD publicados.</span>}
            </HelpTip>
          </span>
        </label>
        {error && <p className="text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!dirty || pending}
            onClick={save}
            className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
          >
            {pending ? "Guardando…" : "Guardar"}
          </button>
          {saved && !dirty && <span className="text-xs text-foreground/60">Guardado: se manda a la web en un momento.</span>}
        </div>
      </div>
    </section>
  );
}
