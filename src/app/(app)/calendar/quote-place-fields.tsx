"use client";

import { useState } from "react";
import { SelectField, TextField } from "@/components/ui/fields";
import { formatArs } from "@/lib/contract";
import {
  defaultPlaceId,
  placesForCar,
  quoteDeliveryFee,
  type LocationCatalog,
} from "@/lib/location-fees";

export type QuotePlaces = {
  /** Hay lugares sincronizados de VikRentCar (si no, no se muestra nada). */
  enabled: boolean;
  pickupPlaceId: number | null;
  returnPlaceId: number | null;
  /** Traslado vigente: el calculado o el que se escribió a mano. */
  fee: number;
  computedFee: number;
  feeInput: string;
  pickupOptions: { id: number; name: string }[];
  returnOptions: { id: number; name: string }[];
  setPickup: (id: number) => void;
  setReturn: (id: number) => void;
  setFeeInput: (value: string) => void;
};

/**
 * Lugar de retiro/devolución y traslado de un presupuesto. Arranca en la
 * oficina (decisión del dueño) o en lo ya guardado al editar. El traslado
 * sigue al calculado como la web (`quoteDeliveryFee`) mientras no se escriba
 * a mano; cambiar un lugar vuelve al calculado.
 */
export function useQuotePlaces(
  catalog: LocationCatalog,
  wpCarId: number | null,
  days: number,
  initial?: { pickupPlaceId: number | null; returnPlaceId: number | null; deliveryFee: number | null },
): QuotePlaces {
  const pickupOptions = placesForCar(catalog, wpCarId, "pickup");
  const returnOptions = placesForCar(catalog, wpCarId, "return");
  const enabled = pickupOptions.length > 0 && returnOptions.length > 0;
  const pick = (saved: number | null | undefined, options: typeof pickupOptions) =>
    saved != null && options.some((p) => p.id === saved) ? saved : defaultPlaceId(options);

  const [pickupPlaceId, setPickupPlaceId] = useState(() => pick(initial?.pickupPlaceId, pickupOptions));
  const [returnPlaceId, setReturnPlaceId] = useState(() => pick(initial?.returnPlaceId, returnOptions));
  // Al editar, el traslado guardado manda (el catálogo pudo cambiar desde
  // entonces) hasta que se toque un lugar.
  const [feeOverride, setFeeOverride] = useState<string | null>(() =>
    initial?.deliveryFee != null && initial.pickupPlaceId != null ? String(initial.deliveryFee) : null,
  );

  const computedFee = enabled ? quoteDeliveryFee(catalog, pickupPlaceId, returnPlaceId, days) : 0;
  const feeInput = feeOverride ?? (computedFee > 0 ? String(computedFee) : "");
  const parsed = Number(feeInput.replace(",", "."));
  const fee = enabled && Number.isFinite(parsed) && parsed > 0 ? parsed : 0;

  return {
    enabled,
    pickupPlaceId,
    returnPlaceId,
    fee,
    computedFee,
    feeInput,
    pickupOptions,
    returnOptions,
    setPickup: (id) => {
      setPickupPlaceId(id);
      setFeeOverride(null);
    },
    setReturn: (id) => {
      setReturnPlaceId(id);
      setFeeOverride(null);
    },
    setFeeInput: setFeeOverride,
  };
}

/** Selectores de lugar + traslado (los `name` van en el FormData del presupuesto). */
export function QuotePlaceFields({ places }: { places: QuotePlaces }) {
  if (!places.enabled) return null;
  const edited = places.fee !== places.computedFee;
  return (
    <div className="rounded-lg border border-foreground/10 p-3 text-sm">
      <p className="mb-2 font-medium text-foreground/70">Lugar de retiro/devolución</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField
          id="pickupPlaceId"
          label="Retiro"
          value={places.pickupPlaceId ?? ""}
          onChange={(e) => places.setPickup(Number(e.target.value))}
        >
          {places.pickupOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="returnPlaceId"
          label="Devolución"
          value={places.returnPlaceId ?? ""}
          onChange={(e) => places.setReturn(Number(e.target.value))}
        >
          {places.returnOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="mt-3">
        <TextField
          id="deliveryFee"
          label="Traslado"
          hint={
            edited
              ? `Calculado como la web: ${places.computedFee > 0 ? formatArs(places.computedFee) : "sin costo"}`
              : places.computedFee > 0
                ? "Calculado como la web, según el auto y los lugares"
                : "Sin costo para estos lugares"
          }
          type="text"
          inputMode="decimal"
          prefix="$"
          value={places.feeInput}
          onChange={(e) => places.setFeeInput(e.target.value)}
        />
      </div>
    </div>
  );
}
