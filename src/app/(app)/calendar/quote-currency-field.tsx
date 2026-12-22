"use client";

import { ToggleButton } from "@/components/ui/toggle-button";
import { formatArs } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { daysBetweenKeys, type QuoteUsdPricing } from "@/lib/usd-pricing/quote";

/**
 * Moneda del presupuesto (v275): pesos o dólares. Arranca en dólares si el
 * retiro es en más días que los del aviso de la web (`defaultQuoteCurrency`).
 * Manda `currency` en el formulario. Sin `onChange`, solo la muestra (al
 * editar un presupuesto guardado la moneda no cambia: el alquiler escrito
 * quedaría en la otra moneda).
 */
export function QuoteCurrencyField({
  currency,
  onChange,
  pricing,
  startKey,
}: {
  currency: Currency;
  onChange?: (next: Currency) => void;
  pricing: QuoteUsdPricing;
  /** Día de retiro, "YYYY-MM-DD". */
  startKey: string;
}) {
  const daysAhead = pricing.todayKey ? daysBetweenKeys(pricing.todayKey, startKey) : null;
  const far = daysAhead != null && daysAhead > pricing.noticeDays;
  const noRate = pricing.rate == null;
  const notes: string[] = [];
  if (currency === "usd") {
    if (pricing.rate != null) {
      notes.push(`Traslado y extras de la web pasados con el dólar de precios (${formatArs(pricing.rate)}).`);
    }
    notes.push("El mensaje aclara que, si paga en pesos, se toma el dólar del día del pago.");
  } else if (far && onChange) {
    notes.push(`Retiro en ${daysAhead} días: la web avisa que a más de ${pricing.noticeDays} días el precio va en dólares.`);
  }

  return (
    <div className="rounded-lg border border-foreground/10 p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium text-foreground/70">Moneda</p>
        {onChange ? (
          <div className="flex gap-1" role="group" aria-label="Moneda del presupuesto">
            <ToggleButton active={currency === "ars"} onClick={() => onChange("ars")}>
              $ Pesos
            </ToggleButton>
            <ToggleButton
              active={currency === "usd"}
              onClick={() => onChange("usd")}
              disabled={noRate && currency !== "usd"}
            >
              US$ Dólares
            </ToggleButton>
          </div>
        ) : (
          <span className="font-semibold">{currency === "usd" ? "US$ Dólares" : "$ Pesos"}</span>
        )}
      </div>
      {noRate && currency === "ars" && onChange ? (
        <p className="mt-2 text-xs text-foreground/50">
          Sin dólar de precios (Vehículos → Tarifas → Precios en USD): por ahora, solo en pesos.
        </p>
      ) : null}
      {notes.length > 0 ? <p className="mt-2 text-xs text-foreground/60">{notes.join(" ")}</p> : null}
      <input type="hidden" name="currency" value={currency} />
    </div>
  );
}
