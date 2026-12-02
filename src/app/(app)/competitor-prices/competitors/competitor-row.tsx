"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toggleCompetitorActive, deleteCompetitor, moveCompetitor } from "../actions";

export type CompetitorHeaderData = {
  id: string;
  name: string;
  url: string | null;
  active: boolean;
  /** null = carga manual (sin búsqueda automática). */
  adapterKey: string | null;
  notes: string | null;
};

/** Encabezado de la tarjeta de un competidor: orden (↑ ↓), nombre, estado, tipo de carga y acciones (desactivar/borrar). */
export function CompetitorHeader({
  competitor: c,
  canMove = { up: false, down: false },
}: {
  competitor: CompetitorHeaderData;
  canMove?: { up: boolean; down: boolean };
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();
  const [moving, startMove] = useTransition();

  function move(direction: "up" | "down") {
    startMove(async () => void (await moveCompetitor(c.id, direction)));
  }

  function handleDelete() {
    setError(null);
    startDelete(async () => {
      try {
        await deleteCompetitor(c.id);
      } catch (err) {
        unstable_rethrow(err);
        setConfirmDelete(false);
        setError(err instanceof Error ? err.message : "No se pudo borrar.");
      }
    });
  }

  if (confirmDelete) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 bg-red-500/5 px-4 py-3">
        <span className="text-sm text-red-700 dark:text-red-400">
          ¿Borrar &quot;{c.name}&quot; con sus autos y todo su historial de precios? No se puede deshacer.
        </span>
        <div className="flex shrink-0 items-center gap-3">
          <button type="button" onClick={() => setConfirmDelete(false)} className="text-xs text-foreground/50" disabled={deleting}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-60"
          >
            {deleting ? "Borrando…" : "Sí, borrar"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 items-start gap-2">
        <div className="flex shrink-0 flex-col">
          <button
            type="button"
            aria-label={`Subir ${c.name}`}
            title="Subir"
            disabled={!canMove.up || moving}
            onClick={() => move("up")}
            className="flex h-8 w-8 items-center justify-center rounded-md text-base text-foreground/70 hover:bg-foreground/5 disabled:opacity-25"
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`Bajar ${c.name}`}
            title="Bajar"
            disabled={!canMove.down || moving}
            onClick={() => move("down")}
            className="flex h-8 w-8 items-center justify-center rounded-md text-base text-foreground/70 hover:bg-foreground/5 disabled:opacity-25"
          >
            ↓
          </button>
        </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-base font-semibold">
          {c.name}
          {!c.active ? <Badge tone="neutral">inactivo</Badge> : null}
        </p>
        <p className="truncate text-xs text-foreground/50">
          {c.url ? (
            <a href={c.url} target="_blank" rel="noreferrer" className="hover:underline">
              {c.url.replace(/^https?:\/\//, "")}
            </a>
          ) : null}
          {c.url ? " · " : null}
          {c.adapterKey ? (
            <>
              búsqueda automática (<code>{c.adapterKey}</code>)
            </>
          ) : (
            "carga manual"
          )}
        </p>
        {c.notes ? <p className="mt-1 text-xs text-foreground/60">{c.notes}</p> : null}
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <form action={toggleCompetitorActive.bind(null, c.id)}>
          <Button type="submit" variant="secondary">
            {c.active ? "Desactivar" : "Reactivar"}
          </Button>
        </form>
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="rounded-md px-2.5 py-2 text-xs font-medium text-red-600 hover:bg-red-500/10"
        >
          Borrar
        </button>
      </div>
    </div>
  );
}
