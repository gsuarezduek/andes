"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/fields";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "@/components/ui/icons";
import type { FineCheckMode } from "@/lib/traffic-fines/jurisdictions";
import { markJurisdictionChecked, runCiudadCheckNow, unmarkJurisdictionChecked } from "@/app/(app)/fines/actions";

export type ReviewRowView = {
  key: string;
  label: string;
  mode: FineCheckMode;
  url: string | null;
  hint: string;
  check: {
    state: string;
    source: "auto" | "manual";
    foundCount: number;
    detail: string | null;
    error: string | null;
    checkedByName: string;
    whenLabel: string;
  } | null;
};

const POLL_MS = 5000;

/**
 * Revisión del mes: una fila por jurisdicción. Ciudad se consulta sola; las
 * demás las marca un empleado con «Revisado» después de mirar el portal o
 * preguntar por WhatsApp. Mientras la consulta de Ciudad corre, se pollea
 * `/api/fines/check-status` y se refresca la página al terminar.
 */
export function MonthlyReview({
  monthLabel,
  rows,
  plates,
  isAdmin,
}: {
  monthLabel: string;
  rows: ReviewRowView[];
  plates: { plate: string; label: string; valid: boolean }[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const running = rows.some((r) => r.check?.state === "running");
  const done = rows.filter((r) => r.check?.state === "done").length;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/fines/check-status", { cache: "no-store" });
        const data = (await res.json()) as { check: { state: string } | null };
        if (data.check?.state !== "running") router.refresh();
      } catch {
        // Sin señal: se reintenta en el próximo intervalo.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Revisión de {monthLabel}</h2>
        <span className={`text-xs ${done === rows.length ? "text-emerald-600" : "text-foreground/60"}`}>
          {done} de {rows.length} revisadas
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-foreground/10">
        {rows.map((r) => (
          <ReviewRow key={r.key} row={r} isAdmin={isAdmin} />
        ))}
      </ul>
      <PlateList plates={plates} />
    </section>
  );
}

function ReviewRow({ row, isAdmin }: { row: ReviewRowView; isAdmin: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const c = row.check;

  function mark() {
    setError(undefined);
    start(async () => {
      const res = await markJurisdictionChecked(row.key, note);
      if ("error" in res) return setError(res.error);
      setNoting(false);
      setNote("");
    });
  }
  function unmark() {
    start(async () => {
      const res = await unmarkJurisdictionChecked(row.key);
      if ("error" in res) setError(res.error);
    });
  }
  function runNow() {
    setError(undefined);
    start(async () => {
      const res = await runCiudadCheckNow();
      if ("error" in res) setError(res.error);
    });
  }

  const statusText = !c
    ? row.mode === "auto"
      ? "Pendiente: se consulta sola desde las 07:00 del día 1"
      : "Pendiente"
    : c.state === "running"
      ? `Consultando… (desde ${c.whenLabel})`
      : c.state === "error"
        ? `No se pudo completar (${c.whenLabel})`
        : `Revisado · ${c.foundCount === 0 ? "sin multas nuevas" : `${c.foundCount} multa${c.foundCount === 1 ? "" : "s"} nueva${c.foundCount === 1 ? "" : "s"}`} · ${c.checkedByName} · ${c.whenLabel}`;
  const statusClass = !c
    ? "text-foreground/60"
    : c.state === "done"
      ? "text-emerald-700 dark:text-emerald-400"
      : c.state === "error"
        ? "text-red-700 dark:text-red-400"
        : "text-blue-700 dark:text-blue-400";

  return (
    <li className="flex flex-col gap-1.5 py-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium">
          {c?.state === "done" && <CheckIcon className="size-4 text-emerald-600" />}
          {row.label}
          {row.mode === "auto" && <span className="rounded bg-foreground/10 px-1.5 py-0.5 text-[10px] font-normal uppercase tracking-wide">Automática</span>}
        </span>
        <div className="flex flex-wrap gap-2">
          {row.url && (
            <a
              href={row.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-foreground/15 px-3 text-xs font-medium hover:bg-foreground/5"
            >
              {row.url.startsWith("https://wa.me") ? "WhatsApp" : "Abrir portal"} <ExternalLinkIcon />
            </a>
          )}
          {row.mode === "auto"
            ? isAdmin && (
                <Button type="button" variant="secondary" className="h-9 text-xs" onClick={runNow} disabled={pending || c?.state === "running"}>
                  {c?.state === "running" ? "Consultando…" : "Consultar ahora"}
                </Button>
              )
            : c?.state === "done" && c.source === "manual"
              ? (
                  <Button type="button" variant="secondary" className="h-9 text-xs" onClick={unmark} disabled={pending}>
                    Deshacer
                  </Button>
                )
              : !noting && (
                  <Button type="button" className="h-9 text-xs" onClick={() => setNoting(true)} disabled={pending}>
                    Revisado
                  </Button>
                )}
        </div>
      </div>
      <p className={`text-xs ${statusClass}`}>{statusText}</p>
      {c?.detail && <p className="text-xs text-foreground/60">{c.detail}</p>}
      {c?.state === "error" && c.error && <p className="whitespace-pre-line text-xs text-red-700 dark:text-red-400">{c.error}</p>}
      {!c && <p className="text-xs text-foreground/50">{row.hint}</p>}
      {noting && (
        <div className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-2">
          <p className="text-xs text-foreground/60">
            Cargá primero las multas que encontraste con «+ Cargar multa». Nota opcional (ej. «consultado por WhatsApp, sin multas»):
          </p>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            className="h-10 rounded-lg border border-foreground/15 bg-transparent px-3 text-base outline-none focus:border-foreground/40"
          />
          <div className="flex gap-2">
            <Button type="button" className="h-9 flex-1 text-xs" onClick={mark} disabled={pending}>
              {pending ? "Guardando…" : "Marcar revisado"}
            </Button>
            <Button type="button" variant="secondary" className="h-9 text-xs" onClick={() => setNoting(false)} disabled={pending}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <FormError>{error}</FormError>
    </li>
  );
}

function PlateList({ plates }: { plates: { plate: string; label: string; valid: boolean }[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // El navegador no dio permiso: queda la patente a la vista para copiarla a mano.
    }
  }
  const valid = plates.filter((p) => p.valid);
  return (
    <details className="rounded-lg border border-foreground/10 text-sm">
      <summary className="cursor-pointer px-3 py-2 text-foreground/70">Patentes de la flota ({valid.length})</summary>
      <div className="flex flex-col gap-2 border-t border-foreground/10 p-3">
        <Button type="button" variant="secondary" className="h-9 w-fit text-xs" onClick={() => copy(valid.map((p) => p.plate).join("\n"), "__all__")}>
          <CopyIcon className="size-4" /> {copied === "__all__" ? "Copiadas" : "Copiar todas"}
        </Button>
        <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {plates.map((p) => (
            <li key={p.plate}>
              <button
                type="button"
                onClick={() => copy(p.plate, p.plate)}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-foreground/5"
              >
                <span className={p.valid ? "" : "text-foreground/40"}>{p.label}</span>
                <span className="text-xs text-foreground/50">{copied === p.plate ? "Copiada" : p.valid ? "Copiar" : "Patente no válida"}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
