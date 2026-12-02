"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import type { CompetitorAlertRule, CompetitorAlertStatus } from "@prisma/client";
import { formatDateTime } from "@/lib/datetime";
import { rangeLabel } from "@/lib/competitor-prices/alert-rules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormError, TextField } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  markAllCompetitorAlertsSeen,
  markCompetitorAlertSeen,
  resolveCompetitorAlert,
  type AlertFormState,
} from "./actions";

export type AlertView = {
  id: string;
  rule: CompetitorAlertRule;
  status: CompetitorAlertStatus;
  title: string;
  message: string;
  categoryId: string | null;
  offsetDays: number;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  resolvedByName: string | null;
  resolutionReason: string | null;
  snoozed: boolean;
  suggestedAction: string | null;
  /** Períodos de temporada alta en los que cae el retiro de la alerta. */
  seasons: string[];
};

const STATUS_BADGE: Record<CompetitorAlertStatus, { label: string; tone: "red" | "neutral" | "emerald" }> = {
  new: { label: "Nueva", tone: "red" },
  seen: { label: "Vista", tone: "neutral" },
  resolved: { label: "Resuelta", tone: "emerald" },
};

export function MarkAllSeenButton({ count }: { count: number }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => void (await markAllCompetitorAlertsSeen()))}
      className="shrink-0 text-xs font-medium text-foreground/70 hover:underline disabled:opacity-50"
    >
      {pending ? "Marcando…" : `Marcar ${count === 1 ? "la nueva" : `las ${count} nuevas`} como vistas`}
    </button>
  );
}

export function AlertList({ alerts }: { alerts: AlertView[] }) {
  if (alerts.length === 0) {
    return (
      <p className="rounded-xl border border-foreground/10 px-4 py-6 text-center text-sm text-foreground/50">
        No hay alertas con este filtro.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {alerts.map((a) => (
        <AlertItem key={a.id} alert={a} />
      ))}
    </ul>
  );
}

function AlertItem({ alert: a }: { alert: AlertView }) {
  const [resolving, setResolving] = useState(false);
  const [pending, startTransition] = useTransition();
  const [state, resolveAction] = useActionState<AlertFormState, FormData>(resolveCompetitorAlert.bind(null, a.id), {});
  const open = a.status !== "resolved";
  const badge = STATUS_BADGE[a.status];
  const changed = a.updatedAt.getTime() - a.createdAt.getTime() > 60_000 && open;

  return (
    <li
      id={`alert-${a.id}`}
      className={`flex flex-col gap-2 rounded-xl border p-4 ${a.status === "new" ? "border-red-500/40" : "border-foreground/10"}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={badge.tone}>{badge.label}</Badge>
        <span className="text-xs text-foreground/50">{rangeLabel(a.offsetDays)}</span>
        {a.seasons.length ? (
          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
            🎉 {a.seasons.join(" · ")}
          </span>
        ) : null}
      </div>
      <p className="text-sm font-semibold">{a.title}</p>
      <p className="text-sm text-foreground/80">{a.message}</p>
      {a.suggestedAction ? (
        <p className="rounded-lg bg-blue-500/10 px-3 py-2 text-sm text-blue-900 dark:text-blue-200">
          <span className="font-semibold">Sugerencia: </span>
          {a.suggestedAction}
        </p>
      ) : null}
      <p className="text-xs text-foreground/50">
        Desde {formatDateTime(a.createdAt)}
        {changed ? ` · actualizada ${formatDateTime(a.updatedAt)}` : ""}
      </p>
      {a.status === "resolved" ? (
        <p className="text-xs text-foreground/60">
          {a.resolvedByName
            ? `Resuelta por ${a.resolvedByName}${a.resolvedAt ? ` el ${formatDateTime(a.resolvedAt)}` : ""}`
            : `Se resolvió sola${a.resolvedAt ? ` el ${formatDateTime(a.resolvedAt)}` : ""}`}
          {a.resolutionReason ? `: ${a.resolutionReason}` : "."}
          {a.snoozed ? " No vuelve a avisar mientras la condición siga." : ""}
        </p>
      ) : null}

      {open ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
          {a.categoryId ? (
            <Link
              href={`/competitor-prices?offset=${a.offsetDays}&focus=${a.categoryId}#cat-${a.categoryId}`}
              className="text-sm font-medium underline"
            >
              Ver en la comparación
            </Link>
          ) : null}
          {a.status === "new" ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => startTransition(async () => void (await markCompetitorAlertSeen(a.id)))}
              className="text-sm font-medium text-foreground/70 hover:underline disabled:opacity-50"
            >
              Marcar vista
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setResolving((v) => !v)}
            className="text-sm font-medium text-foreground/70 hover:underline"
          >
            {resolving ? "Cancelar" : "Resolver"}
          </button>
        </div>
      ) : null}

      {open && resolving ? (
        <form action={resolveAction} className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
          <TextField
            id={`resolve-${a.id}`}
            name="comment"
            label="Comentario (opcional)"
            placeholder="Ej. ya subimos la tarifa en VikRentCar"
          />
          <p className="text-xs text-foreground/50">
            Si la condición sigue, no vuelve a avisar hasta que deje de cumplirse y vuelva a pasar.
          </p>
          <FormError>{state.error}</FormError>
          <div className="flex gap-2">
            <SubmitButton pendingLabel="Resolviendo…">Resolver</SubmitButton>
            <Button type="button" variant="secondary" onClick={() => setResolving(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
