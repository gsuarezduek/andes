"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState } from "react";
import { TextField } from "@/components/ui/fields";
import { Badge } from "@/components/ui/badge";
import { AutosaveStatus } from "@/components/whatsapp-bot/autosave-status";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import { useDebouncedCallback } from "@/lib/client/use-debounced-callback";
import { updateFollowUpStaleDays, updateLabelRules, type LabelRulesPatch } from "@/app/(app)/settings/whatsapp/bot/actions";
import { ALERTS, CATEGORIES, DIRECT_SOURCE_LABEL, SOURCES, STATUSES } from "@/lib/whatsapp/categories";

export type LabelRules = {
  ruleQuoted: boolean;
  ruleToConfirm: boolean;
  ruleConfirmed: boolean;
  urgentHours: number;
  depositPercent: number | null;
  followUpStaleDays: number;
};

const ALERT_RULES: Record<string, string> = {
  transfer: "El bot deriva el chat a una persona. Se apaga cuando alguien del equipo contesta o se vincula una reserva.",
  followUp:
    "El bot cotizó y el cliente quedó en responder (se apaga cuando vuelve a escribir), o llegó un comprobante (queda hasta que alguien la apague o la reserva quede confirmada).",
  urgent: "Retiro en menos de las horas de abajo, reclamo sin contestar o palabra sensible. Se puede apagar a mano por 24 h.",
};

/**
 * Explica el esquema de etiquetas del inbox (v175): estado (uno solo),
 * alertas (combinables), tema y fuente (los pone la IA, de una lista
 * cerrada). Las reglas automáticas del estado se prenden y apagan acá; a
 * mano siempre se puede corregir cualquier etiqueta desde el chat.
 */
export function StatesPanel({ rules }: { rules: LabelRules }) {
  const { pending, saved, run } = useAutosave();
  const [toggles, setToggles] = useState({
    ruleQuoted: rules.ruleQuoted,
    ruleToConfirm: rules.ruleToConfirm,
    ruleConfirmed: rules.ruleConfirmed,
  });
  const [hours, setHours] = useState(String(rules.urgentHours));
  const [deposit, setDeposit] = useState(rules.depositPercent == null ? "" : String(rules.depositPercent));

  const [staleDays, setStaleDays] = useState(String(rules.followUpStaleDays));
  const saveStale = useDebouncedCallback((value: string) => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) run(() => updateFollowUpStaleDays(n));
  }, 600);

  const save = (patch: LabelRulesPatch) => run(() => updateLabelRules(patch));
  const saveHours = useDebouncedCallback((value: string) => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) save({ urgentHours: n });
  }, 600);
  const saveDeposit = useDebouncedCallback((value: string) => {
    if (value.trim() === "") return save({ depositPercent: null });
    const n = Number(value);
    if (Number.isFinite(n) && n > 0 && n <= 100) save({ depositPercent: n });
  }, 600);

  const rule = (key: keyof typeof toggles, label: string, hint: string) => (
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-current"
        checked={toggles[key]}
        onChange={(e) => {
          setToggles({ ...toggles, [key]: e.target.checked });
          save({ [key]: e.target.checked });
        }}
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-foreground/60">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-5">
      <p className="flex items-center gap-1.5 text-sm text-foreground/60">
        <span>
          Cada chat tiene un <b>estado</b>, <b>alertas</b>, un <b>tema</b> y una <b>fuente</b>.
        </span>
        <HelpTip>
          <span>
            Estado, uno solo; alertas, se combinan. La IA solo elige de estas listas, nunca crea etiquetas nuevas. Desde
            el chat se puede corregir cualquiera.
          </span>
          <span>
            Las reglas automáticas solo avanzan el estado y no pisan uno puesto a mano, salvo Confirmado: cuando la
            reserva vinculada está paga o confirmada, el chat pasa a Confirmado aunque alguien haya elegido otro estado.
          </span>
          <span>«Volver a automático» recalcula el estado desde lo que pasó en el chat.</span>
        </HelpTip>
      </p>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Estado</h3>
        <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
          {STATUSES.map((s) => (
            <li key={s.value} className="flex flex-col gap-1 px-4 py-3 text-sm">
              <span className="self-start">
                <Badge tone={s.tone}>{s.label}</Badge>
              </span>
              <p className="text-xs text-foreground/60">{s.hint}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Reglas automáticas del estado</h3>
          <AutosaveStatus pending={pending} saved={saved} />
        </div>
        <p className="text-xs text-foreground/50">
          Solo avanzan (Nuevo → Cotizado → A confirmar → Confirmado), nunca vuelven atrás.
        </p>
        {rule("ruleQuoted", "Cotizado", "Cuando le mandamos un precio al cliente (el bot o alguien del equipo).")}
        {rule(
          "ruleToConfirm",
          "A confirmar",
          "Cuando el bot manda el link de pre-reserva, el cliente acepta una propuesta o manda un comprobante.",
        )}
        {rule(
          "ruleConfirmed",
          "Confirmado",
          "Solo cuando la reserva vinculada en Andes está paga o confirmada. Pasa incluso por encima de un estado puesto a mano.",
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Alertas</h3>
        <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
          {ALERTS.map((a) => (
            <li key={a.value} className="flex flex-col gap-1 px-4 py-3 text-sm">
              <span className="self-start">
                <Badge tone={a.tone}>{a.label}</Badge>
              </span>
              <p className="text-xs text-foreground/60">{ALERT_RULES[a.value]}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Tiempos y comprobantes</h3>
          <AutosaveStatus pending={pending} saved={saved} />
        </div>
        <TextField
          id="urgentHours"
          label="Urgente si el retiro es en menos de (horas)"
          type="number"
          inputMode="numeric"
          min={1}
          max={72}
          value={hours}
          onChange={(e) => {
            setHours(e.target.value);
            saveHours(e.target.value);
          }}
          className="max-w-[8rem]"
        />
        <TextField
          id="followUpStaleDays"
          label="Seguimiento del bot vencido después de (días sin respuesta)"
          type="number"
          inputMode="numeric"
          min={1}
          max={30}
          value={staleDays}
          onChange={(e) => {
            setStaleDays(e.target.value);
            saveStale(e.target.value);
          }}
          className="max-w-[8rem]"
        />
        <TextField
          id="depositPercent"
          label="Seña (% del total) para comparar comprobantes"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          placeholder="Sin seña"
          value={deposit}
          onChange={(e) => {
            setDeposit(e.target.value);
            saveDeposit(e.target.value);
          }}
          className="max-w-[8rem]"
        />
        <p className="text-xs text-foreground/50">
          El monto de un comprobante se compara con el total, el saldo y, si está cargada, la seña. El destinatario se
          compara con las cuentas propias de Configuración → Medios de pago (nombre y, en la referencia, CBU/CVU o
          alias). Nunca se registra el pago en Caja ni se cambia la reserva: lo verifica el equipo.
        </p>
      </section>

      <section className="flex flex-col gap-2 text-sm">
        <h3 className="font-semibold">Tema y fuente (los pone la IA)</h3>
        <p className="text-xs text-foreground/60">
          <span className="font-medium text-foreground/70">Tema: </span>
          {CATEGORIES.map((c) => c.label).join(" · ")}
        </p>
        <p className="text-xs text-foreground/60">
          <span className="font-medium text-foreground/70">Fuente: </span>
          {[...SOURCES.map((s) => s.label), DIRECT_SOURCE_LABEL].join(" · ")}. Si el cliente cuenta de dónde viene, vale
          eso; si ya alquiló antes, Cliente repetido; si no, {DIRECT_SOURCE_LABEL}.
        </p>
      </section>
    </div>
  );
}
