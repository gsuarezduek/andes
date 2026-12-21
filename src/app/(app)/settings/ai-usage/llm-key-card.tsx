"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormError, TextField } from "@/components/ui/fields";
import { SectionHeading } from "@/components/ui/section-heading";
import { SubmitButton } from "@/components/ui/submit-button";
import { removeLlmKey, saveLlmKey, type LlmKeyActionState } from "./actions";

export type LlmKeyCardStatus = {
  source: "settings" | "env" | null;
  last4: string | null;
  hasEnvKey: boolean;
  /** Ya formateada en hora de Mendoza por el server. */
  updatedLabel: string | null;
};

function StatusLine({ status }: { status: LlmKeyCardStatus }) {
  const ending = status.last4 ? <span className="font-mono">••••{status.last4}</span> : null;
  if (status.source === "settings") {
    return (
      <p className="text-sm">
        En uso: la cargada acá, termina en {ending}.
        {status.updatedLabel && <span className="block text-xs text-foreground/50">{status.updatedLabel}</span>}
      </p>
    );
  }
  if (status.source === "env") {
    return (
      <p className="text-sm">
        En uso: la de Railway (<span className="font-mono text-xs">ANTHROPIC_API_KEY</span>), termina en {ending}.
      </p>
    );
  }
  return (
    <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
      No hay ninguna clave cargada: el bot, las etiquetas y la lectura de comprobantes no andan.
    </p>
  );
}

/** Tarjeta de la clave de Anthropic (v260). Solo la ve el propietario. */
export function LlmKeyCard({ status }: { status: LlmKeyCardStatus }) {
  const [editing, setEditing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [keyValue, setKeyValue] = useState("");
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();
  const [state, formAction] = useActionState(async (prev: LlmKeyActionState, formData: FormData) => {
    const result = await saveLlmKey(prev, formData);
    if (result?.saved) {
      setEditing(false);
      setKeyValue("");
    }
    return result;
  }, null);

  function remove() {
    setRemoveError(null);
    startRemove(async () => {
      const result = await removeLlmKey();
      if (result.error) setRemoveError(result.error);
      else setConfirmingRemove(false);
    });
  }

  return (
    <section className="flex flex-col gap-4">
      <SectionHeading description="La que usa Claude en todo Andes: bot, etiquetas, comprobantes, precios e informe mensual.">
        Clave de la API
      </SectionHeading>
      <div className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <StatusLine status={status} />
        {state?.saved && !editing && (
          <p className="text-sm text-green-700 dark:text-green-400">Clave probada y guardada.</p>
        )}

        {editing ? (
          <form action={formAction} className="flex flex-col gap-3">
            <TextField
              id="apiKey"
              label="Clave nueva"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-ant-…"
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              hint="Se prueba contra Anthropic antes de guardarla y se guarda cifrada. Sale de console.anthropic.com → API keys."
              autoFocus
            />
            <FormError>{state?.error}</FormError>
            <div className="flex gap-2">
              <SubmitButton pendingLabel="Probando…" disabled={!keyValue.trim()} className="flex-1">
                Probar y guardar
              </SubmitButton>
              <Button type="button" variant="secondary" onClick={() => { setEditing(false); setKeyValue(""); }}>
                Cancelar
              </Button>
            </div>
          </form>
        ) : confirmingRemove ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              {status.hasEnvKey
                ? "Se borra la clave cargada acá y Andes vuelve a usar la de Railway."
                : "No hay clave de respaldo en Railway: si la quitás, la IA deja de andar en toda la app."}
            </p>
            <FormError>{removeError}</FormError>
            <div className="flex gap-2">
              <Button type="button" variant="danger" onClick={remove} disabled={removing} className="flex-1">
                {removing ? "Quitando…" : "Sí, quitar"}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setConfirmingRemove(false)} disabled={removing}>
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={status.source ? "secondary" : "primary"} onClick={() => setEditing(true)}>
              {status.source === "settings" ? "Reemplazar clave" : "Cargar clave"}
            </Button>
            {status.source === "settings" && (
              <Button type="button" variant="secondary" onClick={() => setConfirmingRemove(true)}>
                Quitar
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
