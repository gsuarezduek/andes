"use client";

import { useActionState, type ReactNode } from "react";
import { rangeLabel } from "@/lib/competitor-prices/alert-rules";
import { FormError, SelectField, TextField } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { saveCompetitorAlertSettings, type AlertFormState } from "../actions";

type Settings = {
  diffThresholdPct: number;
  baseMode: "average" | "minimum";
  minCompetitorsWithPrice: number;
  stockoutThresholdPct: number;
  minCompetitorsQuoting: number;
  weeklyChangePct: number;
  staleDays: number;
  ruleCheaper: boolean;
  rulePricier: boolean;
  ruleLowAvailability: boolean;
  ruleStale: boolean;
  ruleWeeklyChange: boolean;
  dailyHour: number;
  offsetsDays: number[];
};

function RuleToggle({ name, label, checked, children }: { name: string; label: string; checked: boolean; children: ReactNode }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-1 h-5 w-5 shrink-0 accent-foreground" />
      <span className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-foreground/60">{children}</span>
      </span>
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-foreground/10 p-4">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/60">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Formulario de reglas (v136). `<form action>` vuelve los campos a su
 * `defaultValue` al terminar: la `key` con los valores guardados lo remonta
 * con lo nuevo.
 */
export function AlertSettingsForm({
  settings: s,
  categories,
  overrides,
}: {
  settings: Settings;
  categories: { id: string; label: string }[];
  overrides: Record<string, number>;
}) {
  const [state, action] = useActionState<AlertFormState, FormData>(saveCompetitorAlertSettings, {});
  const key = JSON.stringify([s, overrides]);

  return (
    <form key={key} action={action} className="flex flex-col gap-5">
      <Section title="Diferencia de precio">
        <RuleToggle name="ruleCheaper" label="Más baratos que la competencia" checked={s.ruleCheaper}>
          Estamos dejando plata en la mesa.
        </RuleToggle>
        <RuleToggle name="rulePricier" label="Más caros que la competencia" checked={s.rulePricier}>
          Riesgo de perder ventas.
        </RuleToggle>
        <div className="grid grid-cols-2 gap-2">
          <TextField
            id="diffThresholdPct"
            label="Umbral (%)"
            inputMode="numeric"
            defaultValue={s.diffThresholdPct}
            hint="Avisa si la diferencia es esto o más."
          />
          <SelectField id="baseMode" label="Contra" defaultValue={s.baseMode}>
            <option value="average">El promedio</option>
            <option value="minimum">El más barato</option>
          </SelectField>
        </div>
        <TextField
          id="minCompetitorsWithPrice"
          label="Mínimo de competidores con precio"
          inputMode="numeric"
          defaultValue={s.minCompetitorsWithPrice}
          hint="Con menos no se compara (evita avisar por un solo dato). Vale también para la variación semanal."
        />
        <p className="text-xs text-foreground/60">
          &quot;Competencia&quot; = el promedio (o el más barato) de los precios por día de esa categoría y vista, sin
          contar &quot;Sin disponibilidad&quot;. Si algún competidor cotizó en US$, esa celda no se compara: no se
          convierten monedas. &quot;Nosotros&quot; es la tarifa diaria vigente.
        </p>
      </Section>

      <Section title="Umbral por categoría y vista">
        <p className="text-xs text-foreground/60">
          Opcional: reemplaza el umbral de diferencia solo en esa celda. Vacío = usa el general ({s.diffThresholdPct}%).
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-foreground/50">
                <th className="py-1 pr-2 font-medium">Categoría</th>
                {s.offsetsDays.map((o) => (
                  <th key={o} className="px-1 py-1 text-center font-medium">
                    {rangeLabel(o)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id}>
                  <td className="py-1 pr-2">{c.label}</td>
                  {s.offsetsDays.map((o) => (
                    <td key={o} className="px-1 py-1">
                      <input
                        name={`override.${c.id}.${o}`}
                        aria-label={`Umbral ${c.label} ${rangeLabel(o)}`}
                        inputMode="numeric"
                        defaultValue={overrides[`${c.id}.${o}`] ?? ""}
                        placeholder={String(s.diffThresholdPct)}
                        className="w-full min-w-14 rounded-lg border border-foreground/15 bg-background px-2 py-2 text-center"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Disponibilidad de la competencia">
        <RuleToggle name="ruleLowAvailability" label="Poca disponibilidad" checked={s.ruleLowAvailability}>
          Cuenta solo los competidores relevados (con precio o &quot;Sin disponibilidad&quot;); uno sin cotizar no
          cuenta como sin stock.
        </RuleToggle>
        <div className="grid grid-cols-2 gap-2">
          <TextField
            id="stockoutThresholdPct"
            label="% sin disponibilidad"
            inputMode="numeric"
            defaultValue={s.stockoutThresholdPct}
          />
          <TextField
            id="minCompetitorsQuoting"
            label="…o menos de N con precio"
            inputMode="numeric"
            defaultValue={s.minCompetitorsQuoting}
          />
        </div>
      </Section>

      <Section title="Precios viejos y variación">
        <RuleToggle name="ruleStale" label="Precios viejos o sin cotizar" checked={s.ruleStale}>
          Un precio más viejo que los días de abajo, o un competidor activo sin precio ni &quot;Sin disponibilidad&quot;
          en esa vista. Una alerta por categoría y vista.
        </RuleToggle>
        <TextField
          id="staleDays"
          label="Días de precio vigente"
          inputMode="numeric"
          defaultValue={s.staleDays}
          hint="También es el ⏱ de la tabla."
        />
        <RuleToggle name="ruleWeeklyChange" label="Variación semanal brusca" checked={s.ruleWeeklyChange}>
          El precio de un competidor, o el de la competencia en la categoría, cambió contra lo que mostraba la tabla
          hace una semana.
        </RuleToggle>
        <TextField id="weeklyChangePct" label="Umbral de variación (%)" inputMode="numeric" defaultValue={s.weeklyChangePct} />
      </Section>

      <Section title="Revisión diaria">
        <TextField
          id="dailyHour"
          label="Hora (0 a 23, Mendoza)"
          inputMode="numeric"
          defaultValue={s.dailyHour}
          hint="Una vez por día, aunque nadie cargue precios (para los que se ponen viejos)."
        />
      </Section>

      <FormError>{state.error}</FormError>
      {state.ok ? (
        <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
          Guardado. Las alertas ya se revisaron con estos valores.
        </p>
      ) : null}
      <SubmitButton className="self-start" pendingLabel="Guardando…">
        Guardar
      </SubmitButton>
    </form>
  );
}
