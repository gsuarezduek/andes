"use client";

import { TextField } from "@/components/ui/fields";
import { ToggleButton } from "@/components/ui/toggle-button";
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import type { DiscountMode } from "@/lib/agreed-discount";

/** Estado del campo: lo tipeado tal cual, el modo y a qué responde (atajo elegido). */
export type DiscountState = { mode: DiscountMode; raw: string; label: string | null };

export const EMPTY_DISCOUNT: DiscountState = { mode: "percent", raw: "", label: null };

/** Atajo: un descuento por medio de pago («Transferencia o Cripto», 5). */
export type DiscountPreset = { label: string; percent: number };

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/**
 * Descuento acordado (v248): % o monto fijo, con atajos opcionales para los
 * descuentos por medio de pago. Manda `discountMode`, `discountValue` y
 * `discountLabel` en el formulario. `amount` = lo que descuenta hoy (para
 * mostrarlo en pesos cuando es un %), `error` = valor inválido.
 */
export function DiscountField({
  value,
  onChange,
  amount,
  presets = [],
  hint,
  error,
  currency = "ars",
}: {
  value: DiscountState;
  onChange: (next: DiscountState) => void;
  amount: number;
  presets?: DiscountPreset[];
  hint?: React.ReactNode;
  error?: string;
  /** Moneda del monto fijo (presupuesto en dólares, v275). */
  currency?: Currency;
}) {
  const setMode = (mode: DiscountMode) => onChange({ ...value, mode, label: null });
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <TextField
            id="discountValue"
            label="Descuento"
            type="text"
            inputMode="decimal"
            placeholder="0"
            prefix={value.mode === "amount" ? (currency === "usd" ? "US$" : "$") : undefined}
            suffix={value.mode === "percent" ? "%" : undefined}
            value={value.raw}
            onChange={(e) => onChange({ ...value, raw: e.target.value, label: null })}
            error={error}
          />
        </div>
        <div className="flex gap-1 pb-[1px]" role="group" aria-label="Tipo de descuento">
          <ToggleButton active={value.mode === "percent"} onClick={() => setMode("percent")} className="w-11 px-0">
            %
          </ToggleButton>
          <ToggleButton active={value.mode === "amount"} onClick={() => setMode("amount")} className="w-11 px-0">
            $
          </ToggleButton>
        </div>
      </div>
      {presets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const active = value.mode === "percent" && value.label === p.label && Number(value.raw.replace(",", ".")) === p.percent;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() =>
                  onChange(active ? EMPTY_DISCOUNT : { mode: "percent", raw: money(p.percent), label: p.label })
                }
                className={`rounded-full border px-2.5 py-1 text-xs ${active ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "border-foreground/20 text-foreground/70"}`}
              >
                {p.label} −{p.percent.toLocaleString("es-AR")} %
              </button>
            );
          })}
        </div>
      )}
      {!error && (amount > 0 || hint) && (
        <p className="text-xs text-foreground/50">
          {amount > 0 ? `Descuenta ${formatMoney(amount, currency)}${value.label ? ` (pago con ${value.label})` : ""}.` : null}
          {amount > 0 && hint ? " " : null}
          {hint}
        </p>
      )}
      <input type="hidden" name="discountMode" value={value.mode} />
      <input type="hidden" name="discountLabel" value={value.label ?? ""} />
    </div>
  );
}
