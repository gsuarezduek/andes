"use client";

import { useActionState, useState } from "react";
import { FormError, SelectField, TextField } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { createCompetitor, type CompetitorFormState } from "../actions";

/** Alta de competidor: por defecto carga manual (la web es opcional); los adaptadores automáticos quedan como opción avanzada. */
export function NewCompetitorForm({ manualKey, adapterKeys }: { manualKey: string; adapterKeys: string[] }) {
  const [state, action] = useActionState<CompetitorFormState, FormData>(createCompetitor, {});
  const [adapterKey, setAdapterKey] = useState(manualKey);
  const isManual = adapterKey === manualKey;

  return (
    <form action={action} className="flex flex-col gap-3">
      <TextField id="name" label="Nombre" placeholder="Ej. Rentar Low Cost" required />
      <TextField
        id="url"
        label={isManual ? "Sitio web (opcional)" : "Sitio web"}
        type="url"
        placeholder="https://…"
        required={!isManual}
      />
      {adapterKeys.length === 0 ? (
        <input type="hidden" name="adapterKey" value={manualKey} />
      ) : (
      <SelectField
        id="adapterKey"
        label="Carga de precios"
        value={adapterKey}
        onChange={(e) => setAdapterKey(e.target.value)}
        hint={
          isManual
            ? "Los precios por día de cada auto se cargan a mano."
            : "Búsqueda automática en la web del competidor (solo para los sitios ya programados)."
        }
      >
        <option value={manualKey}>Manual</option>
        {adapterKeys.map((key) => (
          <option key={key} value={key}>
            Automática: {key}
          </option>
        ))}
      </SelectField>
      )}
      <FormError>{state.error}</FormError>
      <SubmitButton className="self-start" pendingLabel="Agregando…">
        Agregar competidor
      </SubmitButton>
    </form>
  );
}
