"use client";

import { useEffect, useRef, useState } from "react";
import { TextField } from "@/components/ui/fields";
import { formatArs } from "@/lib/contract";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { joinMethods } from "@/lib/quote-price-options";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { matchPlaceId, placesForCar } from "@/lib/location-fees";
import {
  EXTRA_MAX_QTY,
  estimateRent,
  extraLineAmount,
  extrasForVehicle,
  optionalDiscountLines,
  paymentDiscountLines,
  type RentalPriceCatalog,
  type WebExtra,
} from "@/lib/rental-price";
import { QuotePlaceFields, useQuotePlaces } from "../calendar/quote-place-fields";

export type { RentalPriceCatalog };

export type PriceVehicle = { wpCarId: number | null; dailyRate: number | null; isTruck: boolean; thirdParty: boolean };

function priceLabel(extra: WebExtra): string {
  if (extra.cost == null) return "sin precio en la web";
  return `${formatArs(extra.cost)}${extra.perDay ? " por día" : ""}${extra.hasMany ? " c/u" : ""}`;
}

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
  submitState,
}: {
  /** null = todavía sin auto asignado. */
  vehicle: PriceVehicle | null;
  startAt: string;
  endAt: string;
  catalog: RentalPriceCatalog;
  /** Lugares como los dijo el cliente (alta desde un chat). */
  initialPlaces?: { pickup: string; return: string };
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
          deliveryFee: null,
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
  const [rentOverride, setRentOverride] = useState<string | null>(null);
  const rentInput = rentOverride ?? (estimate ? String(estimate.rent) : "");
  const rent = parseAmount(rentInput) ?? 0;

  const extras = extrasForVehicle(catalog.extras, vehicle ? vehicle.isTruck : null);
  const [qty, setQty] = useState<Record<number, number>>({});
  const setExtraQty = (wpId: number, n: number) =>
    setQty((q) => ({ ...q, [wpId]: Math.max(0, Math.min(EXTRA_MAX_QTY, n)) }));
  const chosen = extras.filter((e) => (qty[e.wpId] ?? 0) > 0);
  const extrasTotal = chosen.reduce((sum, e) => sum + extraLineAmount(e, qty[e.wpId]!, days), 0);

  const total = Math.round(rent + fee + extrasTotal);
  const discounts =
    total > 0
      ? paymentDiscountLines({
          total,
          rentBase: rentOverride == null && estimate ? estimate.listRent : rent,
          others: fee + extrasTotal,
          adjustments: catalog.adjustments,
        })
      : [];

  const cashLines = total > 0 ? optionalDiscountLines(total, catalog.cashDiscounts) : [];

  const rentHint = !datesOk
    ? "Elegí el retiro y la devolución para calcularlo"
    : rentOverride != null
      ? estimate
        ? `Calculado como la web: ${formatArs(estimate.rent)}`
        : `${days} ${days === 1 ? "día" : "días"}`
      : estimate
        ? [
            `${days} ${days === 1 ? "día" : "días"} con la tarifa de la web`,
            estimate.hasSeason ? "con temporada" : null,
            estimate.longRental ? `−${estimate.longRental.percent.toLocaleString("es-AR")} % por alquiler largo` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : vehicle
          ? "Este auto no tiene tarifa de la web: escribí el precio"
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

      {extras.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Extras</p>
          <ul className="flex flex-col divide-y divide-foreground/10 rounded-lg border border-foreground/10">
            {extras.map((e) => {
              const n = qty[e.wpId] ?? 0;
              return (
                <li key={e.wpId} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{e.name}</p>
                    <p className="text-xs text-foreground/60">
                      {priceLabel(e)}
                      {n > 0 ? ` · ${formatArs(extraLineAmount(e, n, days))}` : ""}
                    </p>
                  </div>
                  {e.hasMany ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Sacar ${e.name}`}
                        className="h-9 w-9 rounded-lg border border-foreground/15 text-lg disabled:opacity-30"
                        disabled={n === 0}
                        onClick={() => setExtraQty(e.wpId, n - 1)}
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
                        onClick={() => setExtraQty(e.wpId, n + 1)}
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
                      onChange={(ev) => setExtraQty(e.wpId, ev.target.checked ? 1 : 0)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <input
        type="hidden"
        name="extras"
        value={JSON.stringify(chosen.map((e) => ({ wpId: e.wpId, qty: qty[e.wpId] })))}
      />

      <div className="rounded-lg bg-foreground/5 px-3 py-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium">Total</span>
          <span className="text-lg font-semibold tabular-nums">{total > 0 ? formatArs(total) : "—"}</span>
        </div>
        {total > 0 && (fee > 0 || extrasTotal > 0) && (
          <p className="text-xs text-foreground/60">
            Alquiler {formatArs(rent)}
            {fee > 0 ? ` + traslado ${formatArs(fee)}` : ""}
            {extrasTotal > 0 ? ` + extras ${formatArs(extrasTotal)}` : ""}
          </p>
        )}
        {discounts.map((d) => (
          <p key={d.label} className="text-xs text-foreground/60">
            {formatArs(d.total)} con {joinMethods(d.methods)} ({d.label})
          </p>
        ))}
        {cashLines.map((d) => (
          <p key={`cash-${d.methods[0]}`} className="text-xs text-foreground/60">
            {formatArs(d.total)} pagando todo con {d.methods[0]} ({d.label}, se aplica al cargar el pago)
          </p>
        ))}
        <p className="mt-1 text-xs text-foreground/60">La seña se carga después, con «Agregar pago» en la reserva.</p>
      </div>
    </fieldset>
  );
}
