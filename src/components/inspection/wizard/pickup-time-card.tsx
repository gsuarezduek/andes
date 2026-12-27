import { TextField } from "@/components/ui/fields";
import { HelpTip } from "@/components/ui/help-tip";
import { ToggleButton } from "@/components/ui/toggle-button";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { parseDecimal } from "@/lib/number-input";
import { durationLabel, parsePickupTime, pickupPeriod, timeOrDateTime } from "@/lib/pickup-time";
import type { StepContext } from "./context";
import { pickupCardVisible, pickupReturnMode, suggestedPickupCharge, withPickup } from "./pickup";
import type { Draft } from "./types";

/**
 * «Pactado 14:00 · sale 12:00» (v293): aparece solo si la hora real difiere de
 * la pactada. El empleado elige cuál queda en el contrato y, si el auto sale
 * antes, qué hacer con las horas de más.
 */
export function PickupTimeCard({ ctx }: { ctx: StepContext }) {
  const { draft, setDraft, props } = ctx;
  const pickup = props.pickupContext;
  if (!pickupCardVisible(draft, pickup)) return null;

  const { startAt, endAt } = pickup;
  const change = (c: Partial<Draft>) => setDraft((d) => withPickup(d, c, pickup));
  const choose = (pickupChoice: "real" | "agreed") => change({ pickupChoice, pickupChosenAt: Date.now() });

  const currency = props.currency === "usd" ? "usd" : "ars";
  const at = parsePickupTime(draft.pickedUpAt);
  const minutes = at ? (at.getTime() - startAt.getTime()) / 60_000 : 0;
  const agreedLabel = at ? timeOrDateTime(startAt, at) : formatDateTime(startAt);
  const realLabel = at ? timeOrDateTime(at, startAt) : "—";
  const real = draft.pickupChoice === "real";
  const suggested = suggestedPickupCharge(draft, pickup);
  const mode = pickupReturnMode(draft, pickup);
  const hasTotal = parseDecimal(draft.pricing.total) != null;

  return (
    <div
      data-wizard-field="pickup"
      className={`flex flex-col gap-3 rounded-xl border p-3 ${draft.pickupChoice ? "border-foreground/10" : "border-amber-500/40 bg-amber-500/10"}`}
    >
      <div>
        <p className={`text-sm font-semibold ${draft.pickupChoice ? "" : "text-amber-700 dark:text-amber-400"}`}>
          Pactado {agreedLabel} · sale {realLabel}
        </p>
        {at && minutes !== 0 && (
          <p className="text-xs text-foreground/60">
            {durationLabel(minutes)} {minutes < 0 ? "antes" : "después"} de lo pactado. ¿Qué hora queda en el contrato?
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <ToggleButton active={real} onClick={() => choose("real")}>
          La real
        </ToggleButton>
        <ToggleButton active={draft.pickupChoice === "agreed"} onClick={() => choose("agreed")}>
          La pactada
        </ToggleButton>
      </div>

      {real && (
        <TextField
          id="pickedUpAt"
          label="Salió el auto"
          type="datetime-local"
          value={draft.pickedUpAt}
          onChange={(e) => change({ pickedUpAt: e.target.value })}
        />
      )}

      {real && at && minutes < 0 && suggested === 0 && (
        <p className="text-xs text-foreground/60">Las horas de más entran en los días contratados: no hay nada que cobrar.</p>
      )}

      {real && at && minutes < 0 && suggested !== 0 && (
        <div className="flex flex-col gap-2 border-t border-foreground/10 pt-3">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground/80">
            {durationLabel(minutes)} de más: ¿se cobran?
            <HelpTip>
              Sin cargo o cobrando, la devolución sigue siendo la pactada. El sugerido usa la hora extra del contrato (una
              hora empezada cuenta entera) y se puede cambiar.
            </HelpTip>
          </p>
          <div className="grid grid-cols-2 gap-2">
            <ToggleButton active={mode === "keep"} onClick={() => change({ pickupReturn: "keep" })}>
              Sin cargo
            </ToggleButton>
            <ToggleButton active={mode === "charge"} disabled={!hasTotal} onClick={() => change({ pickupReturn: "charge" })}>
              Cobrar{suggested != null ? ` ${formatMoney(suggested, currency)}` : ""}
            </ToggleButton>
          </div>
          <ToggleButton active={mode === "shift"} onClick={() => change({ pickupReturn: "shift" })}>
            Devuelve antes: {formatDateTime(pickupPeriod(startAt, endAt, at, "shift").endAt)}
          </ToggleButton>
          {!hasTotal && (
            <p className="text-xs text-foreground/60">Para cobrarlas, cargá primero el total en Condiciones.</p>
          )}
          {mode === "charge" && (
            <TextField
              id="pickupCharge"
              label="Cargo por las horas de más"
              hint="Se suma al total del contrato."
              type="text"
              inputMode="decimal"
              prefix={currency === "usd" ? "US$" : "$"}
              placeholder={suggested != null ? String(suggested) : undefined}
              value={draft.pickupCharge}
              onChange={(e) => change({ pickupCharge: e.target.value })}
            />
          )}
        </div>
      )}
    </div>
  );
}
