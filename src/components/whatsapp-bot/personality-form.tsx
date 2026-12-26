"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState } from "react";
import { SelectField, TextareaField } from "@/components/ui/fields";
import { WordChipsInput } from "@/components/whatsapp-bot/word-chips-input";
import { AutosaveStatus } from "@/components/whatsapp-bot/autosave-status";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import { useDebouncedCallback } from "@/lib/client/use-debounced-callback";
import { updatePersonality } from "@/app/(app)/settings/whatsapp/bot/actions";
import { BOT_MODELS, resolveBotModel } from "@/lib/whatsapp/bot/models";
import { formatScheduleHour, scheduleLabel } from "@/lib/whatsapp/bot/schedule";
import { BOOKING_LINK_MINUTES_OPTIONS } from "@/lib/booking-links/web";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function PersonalityForm({
  enabled: initialEnabled,
  onlyNewConversations: initialOnlyNewConversations,
  trainingPhones: initialTrainingPhones,
  prompt: initialPrompt,
  model: initialModel,
  scheduleEnabled: initialScheduleEnabled,
  scheduleFromHour: initialScheduleFromHour,
  scheduleToHour: initialScheduleToHour,
  bookingLinkMinutes: initialBookingLinkMinutes,
}: {
  enabled: boolean;
  scheduleEnabled: boolean;
  scheduleFromHour: number;
  scheduleToHour: number;
  bookingLinkMinutes: number;
  onlyNewConversations: boolean;
  trainingPhones: string[];
  prompt: string;
  model: string;
}) {
  const { pending, saved, run } = useAutosave();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [onlyNewConversations, setOnlyNewConversations] = useState(initialOnlyNewConversations);
  const [trainingPhones, setTrainingPhones] = useState(initialTrainingPhones);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [model, setModel] = useState(resolveBotModel(initialModel).id);
  const [scheduleEnabled, setScheduleEnabled] = useState(initialScheduleEnabled);
  const [scheduleFromHour, setScheduleFromHour] = useState(initialScheduleFromHour);
  const [scheduleToHour, setScheduleToHour] = useState(initialScheduleToHour);
  const [bookingLinkMinutes, setBookingLinkMinutes] = useState(initialBookingLinkMinutes);
  const schedule = scheduleLabel({ scheduleEnabled, scheduleFromHour, scheduleToHour });

  const debouncedSavePrompt = useDebouncedCallback((value: string) => {
    run(() => updatePersonality({ prompt: value.trim() }));
  }, 800);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="text-xs text-foreground/40">Los cambios se guardan solos.</span>
        <AutosaveStatus pending={pending} saved={saved} />
      </div>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            run(() => updatePersonality({ enabled: e.target.checked }));
          }}
          className="h-4 w-4"
        />
        Bot activado
      </label>
      <p className="-mt-2 text-xs text-foreground/50">
        Con esto apagado, ningún mensaje entrante recibe respuesta automática — el resto del inbox sigue funcionando
        normal.
      </p>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={scheduleEnabled}
          onChange={(e) => {
            setScheduleEnabled(e.target.checked);
            run(() => updatePersonality({ scheduleEnabled: e.target.checked }));
          }}
          className="h-4 w-4"
        />
        Responder solo en un horario
      </label>
      {scheduleEnabled ? (
        <div className="-mt-2 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              id="scheduleFromHour"
              label="Desde"
              value={scheduleFromHour}
              onChange={(e) => {
                const hour = Number(e.target.value);
                setScheduleFromHour(hour);
                run(() => updatePersonality({ scheduleFromHour: hour }));
              }}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {formatScheduleHour(h)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="scheduleToHour"
              label="Hasta"
              value={scheduleToHour}
              onChange={(e) => {
                const hour = Number(e.target.value);
                setScheduleToHour(hour);
                run(() => updatePersonality({ scheduleToHour: hour }));
              }}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {formatScheduleHour(h)}
                </option>
              ))}
            </SelectField>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-foreground/50">
            {schedule
              ? `Responde ${schedule} (hora de Mendoza), todos los días.`
              : "Con «Desde» igual a «Hasta» responde las 24 horas."}
            {schedule && (
              <HelpTip>
                Fuera de ese horario no contesta: los mensajes quedan para el equipo y el bot no los responde después.
                Los teléfonos de entrenamiento lo ignoran.
              </HelpTip>
            )}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <SelectField
          id="bookingLinkMinutes"
          label="Bloqueo del link de reserva"
          value={bookingLinkMinutes}
          onChange={(e) => {
            const minutes = Number(e.target.value);
            setBookingLinkMinutes(minutes);
            run(() => updatePersonality({ bookingLinkMinutes: minutes }));
          }}
        >
          {BOOKING_LINK_MINUTES_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m} minutos
            </option>
          ))}
        </SelectField>
        <p className="flex items-center gap-1.5 text-xs text-foreground/50">
          Tiempo que el auto queda bloqueado.
          <HelpTip>Cuando el bot manda un link para reservar en la web, el auto queda bloqueado este tiempo en el calendario («Pendiente de pago»). Pasado ese plazo se libera solo.</HelpTip>
        </p>
      </div>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={onlyNewConversations}
          onChange={(e) => {
            setOnlyNewConversations(e.target.checked);
            run(() => updatePersonality({ onlyNewConversations: e.target.checked }));
          }}
          className="h-4 w-4"
        />
        Dejar de responder apenas un humano contesta esa conversación
      </label>

      <WordChipsInput
        label="Teléfonos de entrenamiento (excepción a la regla de arriba)"
        hint="El bot sigue respondiendo en estos números aunque ya hayas escrito vos — ideal para probar el bot desde tu propio celular sin apagarlo para toda la cuenta. Formato con código de país, ej: 5492611234567."
        words={trainingPhones}
        onChange={(next) => {
          setTrainingPhones(next);
          run(() => updatePersonality({ trainingPhones: next }));
        }}
      />

      <SelectField
        id="model"
        label="Modelo de IA"
        value={model}
        onChange={(e) => {
          setModel(e.target.value);
          run(() => updatePersonality({ model: e.target.value }));
        }}
        hint={`${resolveBotModel(model).description} Lo usan el bot, el borrador con IA y el Playground.`}
      >
        {BOT_MODELS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </SelectField>

      <TextareaField
        id="prompt"
        label="Personalidad e instrucciones"
        value={prompt}
        onChange={(e) => {
          setPrompt(e.target.value);
          debouncedSavePrompt(e.target.value);
        }}
        rows={10}
        hint='Cómo se presenta, tono, qué puede y no puede resolver. Ej: "Sos el asistente de MDZ Rent a Car. Respondé breve, en español, tono cordial. Solo das información general de reservas — nunca inventes precios ni confirmes cambios de fecha, para eso derivá a un humano."'
      />
    </div>
  );
}
