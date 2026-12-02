"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AutoUpdateStatus, AutoCompetitorStatus } from "@/lib/competitor-prices/status";
import { triggerCompetitorPriceCheck } from "./actions";

const POLL_MS = 3_000;

const statusDisplay: Record<
  NonNullable<AutoCompetitorStatus["status"]>,
  { label: string; tone: "neutral" | "blue" | "emerald" | "red" | "amber" }
> = {
  pending: { label: "En cola", tone: "neutral" },
  running: { label: "Buscando…", tone: "blue" },
  ok: { label: "OK", tone: "emerald" },
  error: { label: "Error", tone: "red" },
  timeout: { label: "Timeout", tone: "amber" },
};

const fmt = (iso: string | null) => (iso ? formatDateTime(new Date(iso)) : "nunca");

/**
 * "Actualizar precios ahora" con el estado de cada competidor automático en
 * vivo. La corrida corre en segundo plano en el servidor; acá se consulta
 * `/api/competitor-check-status` cada pocos segundos mientras dura y, al
 * terminar, se recarga la tabla.
 */
export function AutoUpdatePanel({ initial }: { initial: AutoUpdateStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();
  const wasRunning = useRef(initial.running);

  useEffect(() => {
    if (!status.running) return;
    const id = setInterval(async () => {
      try {
        const res = await fetch("/api/competitor-check-status", { cache: "no-store" });
        if (!res.ok) return;
        const next = (await res.json()) as AutoUpdateStatus;
        setStatus(next);
        if (wasRunning.current && !next.running) router.refresh();
        wasRunning.current = next.running;
      } catch {
        // Sin señal: se reintenta en el próximo tick.
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [status.running, router]);

  function start() {
    setError(null);
    startTransition(async () => {
      const result = await triggerCompetitorPriceCheck();
      if (result.error) setError(result.error);
      const res = await fetch("/api/competitor-check-status", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as AutoUpdateStatus;
        wasRunning.current = next.running;
        setStatus(next);
      }
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p>
            <span className="text-foreground/60">Última actualización OK: </span>
            <span className="font-medium">{fmt(status.lastOkAt)}</span>
          </p>
          {status.running ? (
            <p className="text-xs text-blue-600 dark:text-blue-400">
              Actualizando desde {fmt(status.runStartedAt)} — podés seguir usando la app.
            </p>
          ) : null}
        </div>
        <Button type="button" onClick={start} disabled={starting || status.running}>
          {status.running ? "Actualizando…" : starting ? "Arrancando…" : "Actualizar precios ahora"}
        </Button>
      </div>
      {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}

      <ul className="flex flex-col divide-y divide-foreground/5 border-t border-foreground/10">
        {status.competitors.map((c) => {
          const d = c.status ? statusDisplay[c.status] : null;
          return (
            <li key={c.id} className="flex flex-col gap-0.5 py-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{c.name}</span>
                {d ? <Badge tone={d.tone}>{d.label}</Badge> : <Badge>Sin datos</Badge>}
              </div>
              <p className="text-xs text-foreground/50">
                Último OK: {fmt(c.lastOkAt)} · Último intento: {fmt(c.lastAttemptAt)}
                {c.lastAttempts && c.lastAttempts > 1 ? ` (${c.lastAttempts} intentos)` : ""}
              </p>
              {c.lastError ? (
                <p className="break-words text-xs text-red-600 dark:text-red-400">{c.lastError}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
