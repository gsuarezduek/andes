"use client";

import { useState } from "react";
import { TextField } from "@/components/ui/fields";
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { parseSignedAmount, type PriceEditInitial } from "@/lib/rental-price-edit";
import { dayRentFor, type RentalPriceCatalog, type WebExtra } from "@/lib/rental-price";
import { ExtrasChecklist, PriceTotalBox, extrasTotalFor, qtyFromChoices, type ExtraQty } from "./price-parts";
import { DiscountField, EMPTY_DISCOUNT, type DiscountState } from "./discount-field";
import { discountAmountFor, discountInputFrom, discountInputFromRaw, discountPresets } from "@/lib/agreed-discount";

/** Lo que el servidor le pasa al bloque (ver `priceEditFormData`). */
export type PriceEditProps = {
  extras: WebExtra[];
  initial: PriceEditInitial;
  catalog: Pick<RentalPriceCatalog, "adjustments" | "cashDiscounts">;
  /** Alquiler con la tarifa de hoy (la de la web en un auto propio, la de la
   *  ficha en uno de tercero), para «Usar». */
  webRent: number | null;
  /** Moneda de la reserva (v277): en dólares, todos los importes son US$. */
  currency?: Currency;
};

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/**
 * Alquiler, extras de la web (mismo checklist que el alta) y «Traslado y
 * otros», con el total (v229). Los campos van controlados: el reset nativo del
 * `<form action>` no los vuelve al valor de montaje después de guardar.
 * `days` = días con las fechas que quedan (en el formulario de autos de
 * terceros cambian en el mismo envío).
 */
export function RentalPriceEditFields({
  extras,
  initial,
  catalog,
  webRent,
  days,
  currency = "ars",
}: PriceEditProps & { days: number }) {
  const fmt = (n: number | null) => formatMoney(n, currency);
  const prefix = currency === "usd" ? "US$" : "$";
  const [rentInput, setRentInput] = useState(money(initial.rent));
  const [otherInput, setOtherInput] = useState(initial.other === 0 ? "" : money(initial.other));
  const [qty, setQty] = useState<ExtraQty>(() => qtyFromChoices(initial.choices));

  const rent = parseAmount(rentInput) ?? 0;
  const other = parseSignedAmount(otherInput, parseAmount) ?? 0;
  const dayRent = dayRentFor(rent, days);
  const extrasTotal = extrasTotalFor(extras, qty, days, dayRent);
  // Descuento acordado (v248): abre con el guardado.
  const [discountState, setDiscountState] = useState<DiscountState>(() => {
    const d = discountInputFrom(initial.discount);
    return d ? { mode: d.mode, raw: money(d.value), label: d.label ?? null } : EMPTY_DISCOUNT;
  });
  const parsedDiscount = discountInputFromRaw(discountState.mode, discountState.raw, discountState.label, parseAmount);
  const discountAmount = discountAmountFor(
    Math.max(0, rent + other + extrasTotal),
    parsedDiscount === "invalid" ? null : parsedDiscount,
  );
  const total = Math.round(rent + other + extrasTotal - discountAmount);
  const delta = initial.total != null ? total - initial.total : null;

  return (
    <div className="flex flex-col gap-4">
      <TextField
        id="rentAmount"
        label="Alquiler"
        type="text"
        inputMode="decimal"
        prefix={prefix}
        value={rentInput}
        onChange={(e) => setRentInput(e.target.value)}
        hint={
          <>
            {days} {days === 1 ? "día" : "días"}
            {webRent != null && Math.abs(webRent - rent) >= 1 && (
              <>
                {" · "}{currency === "usd" ? "con los precios en USD de Tarifas" : "con la tarifa de hoy"}: {fmt(webRent)}{" "}
                <button type="button" className="font-medium underline" onClick={() => setRentInput(money(webRent))}>
                  Usar
                </button>
              </>
            )}
          </>
        }
      />

      <ExtrasChecklist extras={extras} qty={qty} onChange={setQty} days={days} dayRent={dayRent} currency={currency} />

      <TextField
        id="otherAmount"
        label="Traslado y otros"
        type="text"
        inputMode="text"
        prefix={prefix}
        value={otherInput}
        onChange={(e) => setOtherInput(e.target.value)}
        hint="Traslado, cupón u otros ajustes. Con «-» adelante descuenta."
      />

      <DiscountField
        value={discountState}
        onChange={setDiscountState}
        amount={discountAmount}
        presets={discountPresets(catalog)}
        currency={currency}
        error={parsedDiscount === "invalid" ? "Un número (el % entre 0 y 100)." : undefined}
        hint="El precio que cerraste con el cliente. Sale en el comprobante."
      />

      <PriceTotalBox
        rent={rent}
        other={other}
        otherLabel="traslado y otros"
        extrasTotal={extrasTotal}
        discount={discountAmount}
        catalog={catalog}
        currency={currency}
        footer={
          delta != null && Math.abs(delta) >= 1
            ? `Antes: ${fmt(initial.total)} (${delta > 0 ? "+" : "−"}${fmt(Math.abs(delta))}).`
            : undefined
        }
      />
    </div>
  );
}
