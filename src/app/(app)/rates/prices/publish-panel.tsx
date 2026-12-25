"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { formatArs } from "@/lib/contract";
import { APP_TIME_ZONE } from "@/lib/datetime";
import type { PublishStatus } from "@/lib/usd-pricing/publish";
import { publishPricingAction, restorePricingAction } from "./actions";

export type PublishPanelProps = {
  status: PublishStatus;
  enabled: boolean;
  publishedRate: number | null;
  publishedAt: string | null;
  publishedByName: string | null;
  lastError: string | null;
  lastSummary: string | null;
  hasSnapshot: boolean;
  snapshotAt: string | null;
  unpublishedChanges: boolean;
  /** Lo que se mandaría ahora (null = no hay dólar). */
  plan: { seasons: number; cars: string[]; skipped: { name: string; reason: string }[] } | null;
  currentRate: number | null;
};

const when = new Intl.DateTimeFormat("es-AR", {
  timeZone: APP_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const fmt = (iso: string | null) => (iso ? when.format(new Date(iso)) : "");

const POLL_MS = 3000;

/** «Publicar en la web» de los precios en USD (v268). */
export function PublishPanel(props: PublishPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<"publish" | "restore" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const busy = props.status === "pending" || props.status === "restoring";

  // Mientras corre, consulta el estado por una ruta (no una Server Action) y refresca al terminar.
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(async () => {
      const res = await fetch("/api/usd-pricing/publish-status", { cache: "no-store" }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { status?: string } | null;
      if (data?.status && data.status !== props.status) router.refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [busy, props.status, router]);

  function run(action: () => Promise<{ error?: string }>) {
    setError(null);
    start(async () => {
      const res = await action();
      if (res.error) setError(res.error);
      setConfirm(null);
      router.refresh();
    });
  }

  const skippedByReason = [
    ...(props.plan?.skipped ?? []).reduce((acc, s) => acc.set(s.reason, [...(acc.get(s.reason) ?? []), s.name]), new Map<string, string[]>()),
  ];
  const canPublish = props.plan != null && props.plan.cars.length > 0 && !busy;
  const rateMoved =
    props.enabled && props.publishedRate != null && props.currentRate != null && props.publishedRate !== props.currentRate;

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-foreground/10 bg-foreground/[0.02] p-4 text-sm">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">Publicar en la web</h2>
        <HelpTip>
          Publicar manda a la web los precios y las temporadas de esta pantalla. Una vez publicado, si el dólar de precios se
          mueve más de 2 % contra el publicado
          {props.publishedRate != null ? ` (${formatArs(props.publishedRate)})` : ""}, Andes republica solo.
        </HelpTip>
      </div>

      {props.status === "pending" && <p className="font-medium">Publicando en la web…</p>}
      {props.status === "restoring" && <p className="font-medium">Restaurando la web de antes…</p>}

      {!busy && !props.enabled && props.status !== "error" && (
        <p className="text-foreground/70">
          Todavía no se publicó: la web sigue con sus precios y temporadas de siempre.
          {props.lastSummary ? ` Último: ${props.lastSummary}.` : ""}
        </p>
      )}

      {props.enabled && props.publishedAt && !busy && (
        <p>
          Publicado el {fmt(props.publishedAt)}
          {props.publishedByName ? ` por ${props.publishedByName}` : ""}
          {props.lastSummary ? `: ${props.lastSummary}.` : "."}
        </p>
      )}

      {props.enabled && !busy && props.unpublishedChanges && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-amber-800 dark:text-amber-300">
          Hay cambios sin publicar: la web sigue con lo de la última publicación.
        </p>
      )}

      {(props.status === "error" || props.status === "restore-error") && props.lastError && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-red-800 dark:text-red-300">
          {props.status === "error" ? "No se pudo publicar" : "No se pudo restaurar"}: {props.lastError}. Se reintenta solo
          en el próximo sync (cada 15 minutos).
        </p>
      )}

      {rateMoved && props.currentRate != null && (
        <p className="text-xs text-foreground/60">
          El dólar de precios está en {formatArs(props.currentRate)}; se publicó con{" "}
          {props.publishedRate != null ? formatArs(props.publishedRate) : "otro"}.
        </p>
      )}

      {error && <p className="text-red-700 dark:text-red-400">{error}</p>}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={!canPublish || pending}
          onClick={() => setConfirm("publish")}
          className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
        >
          {props.status === "error" ? "Reintentar ahora" : "Publicar en la web"}
        </button>
        {props.hasSnapshot && (
          <button
            type="button"
            disabled={busy || pending}
            onClick={() => setConfirm("restore")}
            className="rounded-lg border border-foreground/15 px-4 py-2 font-medium disabled:opacity-50"
          >
            Restaurar la web de antes
          </button>
        )}
      </div>
      {props.plan == null && <p className="text-xs text-foreground/60">Sin dólar de precios no se puede publicar.</p>}
      {props.plan != null && props.plan.cars.length === 0 && (
        <p className="text-xs text-foreground/60">Cargá los cuatro precios de al menos un modelo para publicar.</p>
      )}

      <Modal open={confirm === "publish"} onClose={() => setConfirm(null)} title="Publicar en la web" className="max-w-md">
        {props.plan && (
          <div className="flex flex-col gap-3 text-sm">
            <p>
              VikRentCar pasa a cobrar los precios en USD con el dólar de <strong>{formatArs(props.currentRate)}</strong>:
            </p>
            <ul className="list-disc pl-5">
              <li>
                El precio de 1 día de <strong>{props.plan.cars.length}</strong>{" "}
                {props.plan.cars.length === 1 ? "modelo" : "modelos"} (baja base) y su tabla de alquiler largo.
              </li>
              <li>
                <strong>Se reemplazan todas las temporadas de la web</strong> por {props.plan.seasons} de Andes (alta,
                fines de semana largos).
              </li>
            </ul>
            {skippedByReason.map(([reason, names]) => (
              <p key={reason} className="text-foreground/70">
                Quedan con su precio de 1 día y sin temporadas ({reason}): {names.join(", ")}.
              </p>
            ))}
            <p className="text-foreground/70">
              Las reservas ya hechas no cambian.{" "}
              {props.hasSnapshot
                ? `La foto de la web del ${fmt(props.snapshotAt)} sigue guardada para restaurarla.`
                : "Antes, Andes guarda una foto de la web para poder restaurarla."}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 font-medium">
                Cancelar
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(publishPricingAction)}
                className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
              >
                {pending ? "Publicando…" : "Publicar"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={confirm === "restore"}
        onClose={() => setConfirm(null)}
        title="Restaurar la web de antes"
        className="max-w-md"
      >
        <div className="flex flex-col gap-3 text-sm">
          <p>
            Las temporadas y la tabla de precios de VikRentCar vuelven a como estaban el {fmt(props.snapshotAt)}, antes de
            la primera publicación. Andes deja de republicar solo; los precios en USD siguen cargados acá.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 font-medium">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(restorePricingAction)}
              className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
            >
              {pending ? "Restaurando…" : "Restaurar"}
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
