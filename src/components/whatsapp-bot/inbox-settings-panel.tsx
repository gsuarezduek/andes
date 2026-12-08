"use client";

import { useState } from "react";
import { TextField } from "@/components/ui/fields";
import { AutosaveStatus } from "@/components/whatsapp-bot/autosave-status";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import { WordChipsInput } from "@/components/whatsapp-bot/word-chips-input";
import { useDebouncedCallback } from "@/lib/client/use-debounced-callback";
import { updateInboxSettings } from "@/app/(app)/settings/whatsapp/bot/actions";
import type { InboxSettings } from "@/lib/whatsapp/inbox-settings";
import { INACTIVE_DAYS } from "@/lib/whatsapp/triage";

type NumberKey = "slaMinutes" | "businessOpenHour" | "businessCloseHour";

/** Cómo se ordena y etiqueta la bandeja. Nada de esto le escribe al cliente ni depende de que el bot esté prendido. */
export function InboxSettingsPanel({
  config,
  inactiveCount,
  canAutoClose,
}: {
  config: InboxSettings;
  /** Cuántas cerraría hoy el cierre automático (vista previa). */
  inactiveCount: number;
  /** Solo un admin prende o apaga el cierre automático. */
  canAutoClose: boolean;
}) {
  const { pending, saved, run } = useAutosave();
  const [toggles, setToggles] = useState({
    classifyEnabled: config.classifyEnabled,
    autoReadCourtesy: config.autoReadCourtesy,
    autoCloseInactive: config.autoCloseInactive,
  });
  const [words, setWords] = useState(config.alertWords);
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({
    slaMinutes: String(config.slaMinutes),
    businessOpenHour: String(config.businessOpenHour),
    businessCloseHour: String(config.businessCloseHour),
  });

  const saveNumbers = useDebouncedCallback((values: Record<NumberKey, string>) => {
    if (Object.values(values).some((v) => v.trim() === "" || !Number.isFinite(Number(v)))) return;
    run(() =>
      updateInboxSettings({
        slaMinutes: Number(values.slaMinutes),
        businessOpenHour: Number(values.businessOpenHour),
        businessCloseHour: Number(values.businessCloseHour),
      }),
    );
  }, 800);

  const numberField = (key: NumberKey, label: string, min: number, max: number, hint?: string) => (
    <TextField
      id={key}
      label={label}
      hint={hint}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={numbers[key]}
      onChange={(e) => {
        const next = { ...numbers, [key]: e.target.value };
        setNumbers(next);
        saveNumbers(next);
      }}
    />
  );

  const toggle = (key: keyof typeof toggles, label: string, hint: string, disabled = false) => (
    <label className={`flex items-start gap-3 ${disabled ? "opacity-60" : ""}`}>
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-current"
        disabled={disabled}
        checked={toggles[key]}
        onChange={(e) => {
          const next = { ...toggles, [key]: e.target.checked };
          setToggles(next);
          run(() => updateInboxSettings({ [key]: e.target.checked }));
        }}
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-foreground/50">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-foreground/40">Los cambios se guardan solos.</span>
        <AutosaveStatus pending={pending} saved={saved} />
      </div>

      {toggle(
        "classifyEnabled",
        "Etiquetar los chats con IA",
        "Cada mensaje entrante se analiza para ponerle un tema y sacar los datos de la consulta (fechas, lugar, auto). Funciona aunque el bot esté apagado y nunca le escribe al cliente.",
      )}
      {toggle(
        "autoReadCourtesy",
        "Marcar como leídos los mensajes de cortesía",
        'Un "gracias" o "ok" que llega después de una respuesta nuestra sale solo de "No leídas". Si lo último que escribimos fue una pregunta, queda sin leer.',
      )}

      <WordChipsInput
        label="Palabras sensibles"
        hint="Si el cliente las escribe, el chat sube arriba de todo y aparece en Alertas hasta que conteste una persona."
        words={words}
        onChange={(next) => {
          setWords(next);
          run(() => updateInboxSettings({ alertWords: next }));
        }}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {numberField("slaMinutes", "Minutos sin respuesta (rojo)", 5, 1440)}
        {numberField("businessOpenHour", "Atención desde (hora)", 0, 23)}
        {numberField("businessCloseHour", "Atención hasta (hora)", 1, 24)}
      </div>
      <p className="-mt-3 text-xs text-foreground/50">El tiempo sin respuesta solo corre en el horario de atención, todos los días.</p>
      {toggle(
        "autoCloseInactive",
        `Cerrar solas las conversaciones sin mensajes en ${INACTIVE_DAYS} días`,
        `Pasan a Cerradas con el motivo "inactiva", sin borrar nada. Si el cliente vuelve a escribir, se reabren solas. No toca las fijadas, las postulaciones ni los teléfonos de entrenamiento. Hoy se cerrarían ${inactiveCount}.${canAutoClose ? "" : " Solo un admin puede cambiarlo."}`,
        !canAutoClose,
      )}
    </div>
  );
}
