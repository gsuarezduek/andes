"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { compactControlClass } from "@/components/ui/fields";
import { deleteCompetitorCategory, renameCompetitorCategory, type CompetitorFormState } from "../actions";

export type CategoryRowData = {
  id: string;
  label: string;
  /** Vehículos de la flota con esta "Categoría de competencia" en la ficha. */
  vehicles: number;
  /** Autos de competidores cargados con esta categoría. */
  competitorCars: number;
};

function usageText(c: CategoryRowData): string | null {
  const parts: string[] = [];
  if (c.vehicles > 0) parts.push(`${c.vehicles} ${c.vehicles === 1 ? "auto nuestro" : "autos nuestros"}`);
  if (c.competitorCars > 0)
    parts.push(`${c.competitorCars} ${c.competitorCars === 1 ? "auto de competidor" : "autos de competidores"}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Fila de una categoría: ver, renombrar en el lugar o borrar (con confirmación que dice qué queda sin categoría). */
export function CategoryRow({ category: c }: { category: CategoryRowData }) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [state, action] = useActionState<CompetitorFormState, FormData>(
    async (prev, formData) => {
      const result = await renameCompetitorCategory(c.id, prev, formData);
      if (result.ok) setMode("view");
      return result;
    },
    {},
  );
  const [deleting, startDelete] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const usage = usageText(c);

  if (mode === "edit") {
    return (
      <li className="px-4 py-3">
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input
            name="label"
            defaultValue={c.label}
            aria-label="Nombre de la categoría"
            required
            autoFocus
            className={`${compactControlClass} min-w-0 flex-1`}
          />
          <SubmitButton className="h-10" pendingLabel="Guardando…">
            Guardar
          </SubmitButton>
          <button type="button" onClick={() => setMode("view")} className="px-2 text-sm text-foreground/60">
            Cancelar
          </button>
        </form>
        {state.error ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{state.error}</p> : null}
      </li>
    );
  }

  if (mode === "delete") {
    return (
      <li className="flex flex-col gap-2 bg-red-500/5 px-4 py-3">
        <p className="text-sm text-red-700 dark:text-red-400">
          ¿Borrar la categoría &quot;{c.label}&quot;?
          {usage ? ` Quedan sin categoría: ${usage}.` : " No la usa ningún auto."}
        </p>
        {deleteError ? <p className="text-xs text-red-600">{deleteError}</p> : null}
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => setMode("view")} disabled={deleting} className="h-10">
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={deleting}
            className="h-10"
            onClick={() =>
              startDelete(async () => {
                setDeleteError(null);
                const result = await deleteCompetitorCategory(c.id);
                if (result.error) setDeleteError(result.error);
              })
            }
          >
            {deleting ? "Borrando…" : "Sí, borrar"}
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{c.label}</p>
        <p className="text-xs text-foreground/50">{usage ?? "Sin uso"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setMode("edit")}
          className="rounded-md px-2.5 py-2 text-xs font-medium text-foreground/70 hover:bg-foreground/5"
        >
          Renombrar
        </button>
        <button
          type="button"
          onClick={() => setMode("delete")}
          className="rounded-md px-2.5 py-2 text-xs font-medium text-red-600 hover:bg-red-500/10"
        >
          Borrar
        </button>
      </div>
    </li>
  );
}
