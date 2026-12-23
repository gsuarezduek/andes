"use client";

import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { joinMethods } from "@/lib/quote-price-options";
import {
  EXTRA_MAX_QTY,
  extraLineAmount,
  isDayRentOptional,
  optionalDiscountLines,
  paymentDiscountLines,
  type ExtraChoice,
  type RentalPriceCatalog,
  type WebExtra,
} from "@/lib/rental-price";

/**
 * Piezas del precio de una reserva (v206), compartidas por el alta
 * (`RentalPriceFields`), «Editar precio y extras» (v229) y el presupuesto del
 * Calendario (v230): el checklist de extras de la web y el recuadro del total.
 */

function priceLabel(extra: WebExtra, currency: Currency): string {
  if (isDayRentOptional(extra.name)) return `1 día de alquiler${extra.hasMany ? " c/u" : ""}`;
  if (extra.cost == null) return "sin precio en la web";
  return `${formatMoney(extra.cost, currency)}${extra.perDay ? " por día" : ""}${extra.hasMany ? " c/u" : ""}`;
}

/** Cantidad elegida por id de opcional (0 = no elegido). */
export type ExtraQty = Record<number, number>;

export function qtyFromChoices(choices: ExtraChoice[]): ExtraQty {
  return Object.fromEntries(choices.map((c) => [c.wpId, c.qty]));
}

export function choicesFromQty(extras: WebExtra[], qty: ExtraQty): ExtraChoice[] {
  return extras.filter((e) => (qty[e.wpId] ?? 0) > 0).map((e) => ({ wpId: e.wpId, qty: qty[e.wpId]! }));
}

/** `dayRent` = un día de alquiler (`dayRentFor`), para el permiso de cruce a Chile. */
export function extrasTotalFor(extras: WebExtra[], qty: ExtraQty, days: number, dayRent: number | null = null): number {
  return extras.reduce((sum, e) => {
    const n = qty[e.wpId] ?? 0;
    return n > 0 ? sum + extraLineAmount(e, n, days, dayRent) : sum;
  }, 0);
}

/**
 * Checklist de los opcionales de la web: casilla, o − / + si admite varios.
 * Manda la elección en un campo oculto `name` (JSON `[{ wpId, qty }]`, lo lee
 * `parseExtraChoices`). No se muestra si la web no tiene opcionales.
 */
export function ExtrasChecklist({
  extras,
  qty,
  onChange,
  days,
  dayRent = null,
  name = "extras",
  label = "Extras",
  currency = "ars",
}: {
  extras: WebExtra[];
  qty: ExtraQty;
  onChange: (next: ExtraQty) => void;
  days: number;
  /** Un día de alquiler (`dayRentFor`): el permiso de cruce a Chile vale eso. */
  dayRent?: number | null;
  name?: string;
  label?: string;
  /** Moneda en que vienen los precios de `extras` (presupuesto en dólares, v275). */
  currency?: Currency;
}) {
  const setQty = (wpId: number, n: number) =>
    onChange({ ...qty, [wpId]: Math.max(0, Math.min(EXTRA_MAX_QTY, n)) });
  return (
    <>
      {extras.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{label}</p>
          <ul className="flex flex-col divide-y divide-foreground/10 rounded-lg border border-foreground/10">
            {extras.map((e) => {
              const n = qty[e.wpId] ?? 0;
              return (
                <li key={e.wpId} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{e.name}</p>
                    <p className="text-xs text-foreground/60">
                      {priceLabel(e, currency)}
                      {n > 0 ? ` · ${formatMoney(extraLineAmount(e, n, days, dayRent), currency)}` : ""}
                    </p>
                  </div>
                  {e.hasMany ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Sacar ${e.name}`}
                        className="h-9 w-9 rounded-lg border border-foreground/15 text-lg disabled:opacity-30"
                        disabled={n === 0}
                        onClick={() => setQty(e.wpId, n - 1)}
                      >
                        −
                      </button>
                      <span className="w-6 text-center text-sm tabular-nums" aria-label={`Cantidad de ${e.name}`}>
                        {n}
                      </span>
                      <button
                        type="button"
                        aria-label={`Sumar ${e.name}`}
                        className="h-9 w-9 rounded-lg border border-foreground/15 text-lg disabled:opacity-30"
                        disabled={n >= EXTRA_MAX_QTY}
                        onClick={() => setQty(e.wpId, n + 1)}
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={e.name}
                      className="h-5 w-5"
                      checked={n > 0}
                      onChange={(ev) => setQty(e.wpId, ev.target.checked ? 1 : 0)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <input type="hidden" name={name} value={JSON.stringify(choicesFromQty(extras, qty))} />
    </>
  );
}

/**
 * Total = alquiler + traslado (u «otros») + extras, con el desglose y lo que
 * queda con los descuentos por medio de pago (los de la web y los opcionales
 * de Andes, v207). `footer` = aclaración de abajo.
 */
export function PriceTotalBox({
  rent,
  other,
  otherLabel = "traslado",
  extrasTotal,
  discount = 0,
  catalog,
  footer,
  currency = "ars",
}: {
  /** Moneda de los importes (v277: reserva en dólares). */
  currency?: Currency;
  rent: number;
  other: number;
  otherLabel?: string;
  extrasTotal: number;
  /** Descuento acordado (v248), en pesos: se resta del total. */
  discount?: number;
  catalog: Pick<RentalPriceCatalog, "adjustments" | "cashDiscounts">;
  footer?: React.ReactNode;
}) {
  const fmt = (n: number) => formatMoney(n, currency);
  const total = Math.round(rent + other + extrasTotal - discount);
  // Con descuento acordado, el total ya es el precio cerrado con el cliente:
  // no se ofrecen los de cada medio de pago (se descontaría dos veces).
  const discounts = total > 0 && discount <= 0 ? paymentDiscountLines({ total, adjustments: catalog.adjustments }) : [];
  const cashLines = total > 0 && discount <= 0 ? optionalDiscountLines(total, catalog.cashDiscounts) : [];
  return (
    <div className="rounded-lg bg-foreground/5 px-3 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">Total</span>
        <span className="text-lg font-semibold tabular-nums">{total > 0 ? fmt(total) : "—"}</span>
      </div>
      {total > 0 && (other !== 0 || extrasTotal > 0 || discount > 0) && (
        <p className="text-xs text-foreground/60">
          Alquiler {fmt(rent)}
          {other > 0 ? ` + ${otherLabel} ${fmt(other)}` : ""}
          {other < 0 ? ` − ${otherLabel} ${fmt(-other)}` : ""}
          {extrasTotal > 0 ? ` + extras ${fmt(extrasTotal)}` : ""}
          {discount > 0 ? ` − descuento ${fmt(discount)}` : ""}
        </p>
      )}
      {total > 0 && discount > 0 && (
        <p className="text-xs text-foreground/60">Es el total que ve el cliente en el comprobante.</p>
      )}
      {discounts.map((d) => (
        <p key={d.label} className="text-xs text-foreground/60">
          {fmt(d.total)} con {joinMethods(d.methods)} ({d.label})
        </p>
      ))}
      {cashLines.map((d) => (
        <p key={`cash-${d.methods[0]}`} className="text-xs text-foreground/60">
          {fmt(d.total)} pagando todo con {d.methods[0]} ({d.label}, se aplica al cargar el pago)
        </p>
      ))}
      {footer && <p className="mt-1 text-xs text-foreground/60">{footer}</p>}
    </div>
  );
}
