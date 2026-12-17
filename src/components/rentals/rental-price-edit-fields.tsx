"use client";

import { useState } from "react";
import { TextField } from "@/components/ui/fields";
import { formatArs } from "@/lib/contract";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { parseSignedAmount, type PriceEditInitial } from "@/lib/rental-price-edit";
import { dayRentFor, type RentalPriceCatalog, type WebExtra } from "@/lib/rental-price";
import { ExtrasChecklist, PriceTotalBox, extrasTotalFor, qtyFromChoices, type ExtraQty } from "./price-parts";

/** Lo que el servidor le pasa al bloque (ver `priceEditFormData`). */
export type PriceEditProps = {
  extras: WebExtra[];
  initial: PriceEditInitial;
  catalog: Pick<RentalPriceCatalog, "adjustments" | "cashDiscounts">;
  /** Alquiler como lo cobraría hoy la web (autos propios con tarifa), para «Usar». */
  webRent: number | null;
};

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/**
 * Alquiler, extras de la web (mismo checklist que el alta) y «Traslado y
 * otros», con el total (v229). Los campos van controlados: el reset nativo del
 * `<form action>` no los vuelve al valor de montaje después de guardar.
 * `days` = días con las fechas que quedan (en el formulario de autos de
 * terceros cambian en el mismo envío).
 */
export function RentalPriceEditFields({ extras, initial, catalog, webRent, days }: PriceEditProps & { days: number }) {
  const [rentInput, setRentInput] = useState(money(initial.rent));
  const [otherInput, setOtherInput] = useState(initial.other === 0 ? "" : money(initial.other));
  const [qty, setQty] = useState<ExtraQty>(() => qtyFromChoices(initial.choices));

  const rent = parseAmount(rentInput) ?? 0;
  const other = parseSignedAmount(otherInput, parseAmount) ?? 0;
  const dayRent = dayRentFor(rent, days);
  const extrasTotal = extrasTotalFor(extras, qty, days, dayRent);
  const total = Math.round(rent + other + extrasTotal);
  const delta = initial.total != null ? total - initial.total : null;

  return (
    <div className="flex flex-col gap-4">
      <TextField
        id="rentAmount"
        label="Alquiler"
        type="text"
        inputMode="decimal"
        prefix="$"
        value={rentInput}
        onChange={(e) => setRentInput(e.target.value)}
        hint={
          <>
            {days} {days === 1 ? "día" : "días"}
            {webRent != null && Math.abs(webRent - rent) >= 1 && (
              <>
                {" · "}como la web hoy: {formatArs(webRent)}{" "}
                <button type="button" className="font-medium underline" onClick={() => setRentInput(money(webRent))}>
                  Usar
                </button>
              </>
            )}
          </>
        }
      />

      <ExtrasChecklist extras={extras} qty={qty} onChange={setQty} days={days} dayRent={dayRent} />

      <TextField
        id="otherAmount"
        label="Traslado y otros"
        type="text"
        inputMode="text"
        prefix="$"
        value={otherInput}
        onChange={(e) => setOtherInput(e.target.value)}
        hint="Traslado, cupón u otros ajustes. Con «-» adelante descuenta."
      />

      <PriceTotalBox
        rent={rent}
        other={other}
        otherLabel="traslado y otros"
        extrasTotal={extrasTotal}
        catalog={catalog}
        footer={
          delta != null && Math.abs(delta) >= 1
            ? `Antes: ${formatArs(initial.total)} (${delta > 0 ? "+" : "−"}${formatArs(Math.abs(delta))}).`
            : undefined
        }
      />
    </div>
  );
}
