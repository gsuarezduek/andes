"use client";

import { useEffect, useRef, useState } from "react";
import { TextField } from "@/components/ui/fields";
import { formatArs } from "@/lib/contract";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { matchPlaceId, placesForCar } from "@/lib/location-fees";
import { dayRentFor, estimateRent, extrasForVehicle, type ExtraChoice, type RentalPriceCatalog } from "@/lib/rental-price";
import { ExtrasChecklist, PriceTotalBox, extrasTotalFor, qtyFromChoices, type ExtraQty } from "@/components/rentals/price-parts";
import { QuotePlaceFields, useQuotePlaces } from "../calendar/quote-place-fields";
import { DiscountField, EMPTY_DISCOUNT, type DiscountState } from "@/components/rentals/discount-field";
import { discountAmountFor, discountInputFromRaw, discountPresets, type DiscountInput } from "@/lib/agreed-discount";

export type { RentalPriceCatalog };

export type PriceVehicle = { wpCarId: number | null; dailyRate: number | null; isTruck: boolean; thirdParty: boolean };

/**
 * Precio del alta de una reserva manual (v206): lugares y traslado, alquiler y
 * extras precargados como la web, todo editable. Se monta con `key` del auto:
 * al cambiar de auto vuelve a lo calculado para ese auto.
 */
export function RentalPriceFields({
  vehicle,
  startAt,
  endAt,
  catalog,
  initialPlaces,
  initialPrice,
  submitState,
}: {
  /** null = todavía sin auto asignado. */
  vehicle: PriceVehicle | null;
  startAt: string;
  endAt: string;
  catalog: RentalPriceCatalog;
  /** Lugares como los dijo el cliente (alta desde un chat). */
  initialPlaces?: { pickup: string; return: string };
  /** Precio que trae un presupuesto (v230, «Pasar a reserva»): alquiler, traslado, extras y descuento (v248). */
  initialPrice?: { rent: number | null; deliveryFee: number | null; extras: ExtraChoice[]; discount?: DiscountInput | null };
  /** Resultado del último envío del formulario (ver el efecto de abajo). */
  submitState?: unknown;
}) {
  const start = startAt ? mendozaWallTimeToUtc(startAt) : null;
  const end = endAt ? mendozaWallTimeToUtc(endAt) : null;
  const datesOk = start != null && end != null && end > start;
  const days = datesOk ? quoteBillableDays(start, end) : 1;

  const wpCarId = vehicle?.wpCarId ?? null;
  // Un auto de tercero no está en la web: sus lugares se escriben aparte.
  const showPlaces = !vehicle?.thirdParty;
  const places = useQuotePlaces(
    catalog.location,
    wpCarId,
    days,
    initialPlaces
      ? {
          pickupPlaceId: matchPlaceId(placesForCar(catalog.location, wpCarId, "pickup"), initialPlaces.pickup || null),
          returnPlaceId: matchPlaceId(placesForCar(catalog.location, wpCarId, "return"), initialPlaces.return || null),
          deliveryFee: initialPrice?.deliveryFee ?? null,
        }
      : undefined,
  );
  // El reset nativo del <form action> vuelve los <select> a su primera opción
  // después de cada envío, sin que React se entere (mismo problema que el
  // selector de vehículo de `RentalForm`): se reafirman a mano.
  const boxRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const set = (sel: string, v: number | null) => {
      const el = box.querySelector<HTMLSelectElement>(sel);
      if (el && v != null) el.value = String(v);
    };
    set("#pickupPlaceId", places.pickupPlaceId);
    set("#returnPlaceId", places.returnPlaceId);
  }, [submitState, places.pickupPlaceId, places.returnPlaceId]);

  const fee = showPlaces && places.enabled ? (parseAmount(places.feeInput) ?? 0) : 0;

  const estimate = datesOk
    ? estimateRent({
        dailyRate: vehicle?.dailyRate ?? null,
        wpCarId,
        seasonRows: catalog.seasonRows,
        startAt: start,
        endAt: end,
        now: new Date(catalog.now),
        extraHourPercent: catalog.extraHourPercent,
        longRentalTiers: catalog.longRentalTiers,
      })
    : null;
  // El alquiler sigue a lo calculado mientras el empleado no lo escriba.
  const [rentOverride, setRentOverride] = useState<string | null>(
    initialPrice?.rent != null ? String(initialPrice.rent) : null,
  );
  const rentInput = rentOverride ?? (estimate ? String(estimate.rent) : "");
  const rent = parseAmount(rentInput) ?? 0;

  const extras = extrasForVehicle(catalog.extras, vehicle ? vehicle.isTruck : null);
  const [qty, setQty] = useState<ExtraQty>(() => qtyFromChoices(initialPrice?.extras ?? []));
  // El permiso de cruce a Chile vale un día del alquiler que figura arriba.
  const dayRent = dayRentFor(rent, days);
  const extrasTotal = extrasTotalFor(extras, qty, days, dayRent);

  // Descuento acordado (v248): el total que se guarda ya lo trae restado.
  const [discountState, setDiscountState] = useState<DiscountState>(() => {
    const d = initialPrice?.discount;
    return d ? { mode: d.mode, raw: String(d.value), label: d.label ?? null } : EMPTY_DISCOUNT;
  });
  const parsedDiscount = discountInputFromRaw(discountState.mode, discountState.raw, discountState.label, parseAmount);
  const discountAmount = discountAmountFor(rent + fee + extrasTotal, parsedDiscount === "invalid" ? null : parsedDiscount);

  // Un auto de tercero no está en la web: su tarifa es la de la ficha (v272).
  const rateSource = vehicle?.thirdParty ? "la tarifa del auto" : "la tarifa de la web";
  const rentHint = !datesOk
    ? "Elegí el retiro y la devolución para calcularlo"
    : rentOverride != null
      ? estimate
        ? `Calculado con ${rateSource}: ${formatArs(estimate.rent)}`
        : `${days} ${days === 1 ? "día" : "días"}`
      : estimate
        ? [
            `${days} ${days === 1 ? "día" : "días"} con ${rateSource}`,
            estimate.hasSeason ? "con temporada" : null,
            estimate.longRental ? `−${estimate.longRental.percent.toLocaleString("es-AR")} % por alquiler largo` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : vehicle
          ? vehicle.thirdParty
            ? "Este auto no tiene tarifa: cargala en su ficha o escribí el precio"
            : "Este auto no tiene tarifa de la web: escribí el precio"
          : "Sin auto asignado: escribí el precio o elegí el auto para calcularlo";

  return (
    <fieldset ref={boxRef} className="flex flex-col gap-4 rounded-xl border border-foreground/10 p-3">
      <legend className="px-1 text-sm font-semibold">Precio</legend>

      {showPlaces && <QuotePlaceFields places={places} />}
      {showPlaces && places.enabled && (
        <>
          <input type="hidden" name="pickupPlaceName" value={places.pickupOptions.find((p) => p.id === places.pickupPlaceId)?.name ?? ""} />
          <input type="hidden" name="returnPlaceName" value={places.returnOptions.find((p) => p.id === places.returnPlaceId)?.name ?? ""} />
        </>
      )}

      <TextField
        id="rentAmount"
        label="Alquiler"
        type="text"
        inputMode="decimal"
        prefix="$"
        value={rentInput}
        onChange={(e) => setRentOverride(e.target.value)}
        hint={rentHint}
      />

      <ExtrasChecklist extras={extras} qty={qty} onChange={setQty} days={days} dayRent={dayRent} />

      <DiscountField
        value={discountState}
        onChange={setDiscountState}
        amount={discountAmount}
        presets={discountPresets(catalog)}
        error={parsedDiscount === "invalid" ? "Un número (el % entre 0 y 100)." : undefined}
        hint="Opcional: el precio que cerraste con el cliente. Sobre alquiler, traslado y extras."
      />

      <PriceTotalBox
        rent={rent}
        other={fee}
        extrasTotal={extrasTotal}
        discount={discountAmount}
        catalog={catalog}
        footer="La seña se carga después, con «Agregar pago» en la reserva."
      />
    </fieldset>
  );
}
