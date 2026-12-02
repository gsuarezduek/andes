"use client";

import { useState, useTransition } from "react";
import { formatMonthDay, type SeasonPeriod } from "@/lib/competitor-prices/seasons";
import { Button } from "@/components/ui/button";
import { FormError, TextField } from "@/components/ui/fields";
import { deleteCompetitorSeason, saveCompetitorSeason } from "../actions";

/**
 * v142: períodos de temporada alta (todos los años). Campos controlados: lo
 * tipeado sobrevive a un error. Se destacan en el Panorama, la Comparación y
 * las alertas cuyo retiro cae adentro; no cambian umbrales.
 */
export function SeasonsEditor({ seasons }: { seasons: SeasonPeriod[] }) {
  return (
    <section id="temporada" className="flex scroll-mt-24 flex-col gap-4 rounded-xl border border-foreground/10 p-4">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Temporada alta</h2>
        <p className="mt-1 text-xs text-foreground/60">
          Períodos que se repiten todos los años (día/mes). Si el fin es antes que el inicio, cruza el año (ej. 24/12 →
          02/01). Se destacan en el Panorama, la Comparación y las alertas de esos retiros; no cambian los umbrales.
        </p>
      </div>
      <ul className="flex flex-col gap-3">
        {seasons.map((s) => (
          <SeasonRow key={`${s.id}-${s.label}-${s.fromMonthDay}-${s.toMonthDay}`} season={s} />
        ))}
      </ul>
      <SeasonRow season={null} />
    </section>
  );
}

function SeasonRow({ season }: { season: SeasonPeriod | null }) {
  const [label, setLabel] = useState(season?.label ?? "");
  const [from, setFrom] = useState(season ? formatMonthDay(season.fromMonthDay) : "");
  const [to, setTo] = useState(season ? formatMonthDay(season.toMonthDay) : "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const id = season?.id ?? "new";

  function save() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const r = await saveCompetitorSeason(season?.id ?? null, { label, from, to });
      if (r.error) return setError(r.error);
      if (!season) {
        setLabel("");
        setFrom("");
        setTo("");
      }
      setSaved(true);
    });
  }

  function remove() {
    if (!season) return;
    startTransition(async () => void (await deleteCompetitorSeason(season.id)));
  }

  const Wrapper = season ? "li" : "div";
  return (
    <Wrapper className={`flex flex-col gap-2 ${season ? "" : "border-t border-foreground/10 pt-4"}`}>
      {season ? null : <p className="text-xs font-medium text-foreground/60">Agregar período</p>}
      <div className="grid grid-cols-[1fr_5rem_5rem] gap-2">
        <TextField
          id={`season-${id}-label`}
          label="Nombre"
          placeholder="Ej. Vendimia"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <TextField
          id={`season-${id}-from`}
          label="Desde"
          placeholder="20/02"
          inputMode="numeric"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          id={`season-${id}-to`}
          label="Hasta"
          placeholder="10/03"
          inputMode="numeric"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      <FormError>{error}</FormError>
      <div className="flex items-center gap-3">
        <Button type="button" variant="secondary" onClick={save} disabled={pending}>
          {pending ? "Guardando…" : season ? "Guardar" : "Agregar"}
        </Button>
        {season ? (
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
          >
            Borrar
          </button>
        ) : null}
        {saved ? <span className="text-xs text-emerald-700 dark:text-emerald-400">Guardado.</span> : null}
      </div>
    </Wrapper>
  );
}
