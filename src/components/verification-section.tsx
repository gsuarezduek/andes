"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { VerifiedIcon } from "@/components/ui/icons";
import { formatDateTime } from "@/lib/datetime";

export type VerificationEvent = {
  id: string;
  action: "verified" | "unverified" | "auto_unverified";
  reason: string | null;
  byName: string;
  createdAt: Date;
};

const eventLabel: Record<VerificationEvent["action"], string> = {
  verified: "Verificada",
  unverified: "Verificación quitada",
  auto_unverified: "Verificación quitada automáticamente",
};

/**
 * Verificación de una reserva (alquiler o habitación) por un admin: "revisé
 * todo, los pagos están donde deben". Todos los roles ven el estado; solo el
 * admin puede verificar/quitar y ve el historial. Presentacional — las
 * acciones de verificar/quitar ya vienen atadas al id correspondiente (ver
 * `RentalVerificationSection`/`RoomBookingVerificationSection`), así este
 * componente no sabe si está verificando un alquiler o una habitación.
 *
 * `variant="inline"`: una línea, sin tarjeta propia, para ir dentro de otra
 * (el alquiler la pone al pie de las notas del equipo). Default `card`.
 *
 * Verificar y quitar cambian en pantalla al instante (`useOptimistic`, v289):
 * mientras responde el servidor se ve «Verificada · ahora»; si falla, vuelve
 * y muestra el error.
 */
export function VerificationSection({
  verified,
  isAdmin,
  history,
  onVerify,
  onUnverify,
  variant = "card",
}: {
  verified: { byName: string | null; at: Date } | null;
  isAdmin: boolean;
  history: VerificationEvent[];
  onVerify: () => Promise<{ error?: string }>;
  onUnverify: () => Promise<{ error?: string }>;
  variant?: "card" | "inline";
}) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const [shown, setShown] = useOptimistic(verified);

  function run(action: () => Promise<{ error?: string }>, next: typeof verified) {
    setError(undefined);
    start(async () => {
      setShown(next);
      const res = await action();
      if (res.error) setError(res.error);
      setConfirmingRemove(false);
    });
  }

  if (variant === "inline") {
    return (
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          {shown ? (
            <div className="min-w-0 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <VerifiedIcon className="size-3.5 shrink-0" /> Verificada
              </p>
              <p className="text-foreground/50">
                {shown.byName ? `${shown.byName} · ` : ""}
                {formatDateTime(shown.at)}
              </p>
            </div>
          ) : (
            <p className="text-xs text-foreground/50">Sin verificar por un admin</p>
          )}
          {isAdmin && !shown && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(onVerify, { byName: null, at: new Date() })}
              className="h-8 shrink-0 rounded-lg border border-foreground/15 px-3 text-xs font-semibold hover:bg-foreground/5 disabled:opacity-50"
            >
              Verificar reserva
            </button>
          )}
          {isAdmin && shown && !confirmingRemove && (
            <button
              type="button"
              onClick={() => setConfirmingRemove(true)}
              className="shrink-0 text-xs font-medium text-foreground/50 hover:text-foreground"
            >
              Quitar
            </button>
          )}
        </div>
        {isAdmin && shown && confirmingRemove && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
            <p className="text-xs">¿Quitar la verificación? Queda en el historial.</p>
            <div className="flex shrink-0 gap-3">
              <button type="button" disabled={pending} onClick={() => run(onUnverify, null)} className="text-xs font-semibold text-red-600">
                Sí, quitar
              </button>
              <button type="button" disabled={pending} onClick={() => setConfirmingRemove(false)} className="text-xs font-medium text-foreground/60">
                Cancelar
              </button>
            </div>
          </div>
        )}
        {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        {isAdmin && history.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-foreground/60">Historial de verificación ({history.length})</summary>
            <VerificationHistory history={history} />
          </details>
        )}
      </section>
    );
  }

  return (
    <section
      className={`flex flex-col gap-3 rounded-xl border p-4 ${
        shown ? "border-emerald-500/40 bg-emerald-500/5" : "border-foreground/10 bg-foreground/[0.03]"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          {shown ? (
            <>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                <VerifiedIcon className="size-4" /> Verificada
              </p>
              <p className="text-xs text-foreground/60">
                {shown.byName ? `por ${shown.byName} · ` : ""}
                {formatDateTime(shown.at)}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-foreground/70">Sin verificar</p>
              <p className="text-xs text-foreground/50">Un admin todavía no revisó esta reserva.</p>
            </>
          )}
        </div>

        {isAdmin && !shown && (
          <Button type="button" disabled={pending} onClick={() => run(onVerify, { byName: null, at: new Date() })} className="shrink-0">
            Verificar reserva
          </Button>
        )}
        {isAdmin && shown && !confirmingRemove && (
          <Button type="button" variant="secondary" onClick={() => setConfirmingRemove(true)} className="shrink-0">
            Quitar
          </Button>
        )}
      </div>

      {isAdmin && shown && confirmingRemove && (
        <div className="flex flex-col gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
          <p className="text-sm">¿Quitar la verificación de esta reserva? Queda registrado en el historial.</p>
          <div className="flex gap-2">
            <Button type="button" variant="danger" disabled={pending} onClick={() => run(onUnverify, null)} className="flex-1">
              Sí, quitar
            </Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setConfirmingRemove(false)} className="flex-1">
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {error && <p className="text-xs font-medium text-red-600">{error}</p>}

      {isAdmin && history.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-foreground/60">Historial de verificación ({history.length})</summary>
          <VerificationHistory history={history} />
        </details>
      )}
    </section>
  );
}

function VerificationHistory({ history }: { history: VerificationEvent[] }) {
  return (
    <ul className="mt-2 flex flex-col gap-1.5">
      {history.map((h) => (
        <li key={h.id} className="rounded-md bg-foreground/[0.04] px-2 py-1.5">
          <p className="font-medium">
            {eventLabel[h.action]} · {h.byName}
          </p>
          <p className="text-foreground/50">{formatDateTime(h.createdAt)}</p>
          {h.reason && <p className="text-foreground/70">{h.reason}</p>}
        </li>
      ))}
    </ul>
  );
}
