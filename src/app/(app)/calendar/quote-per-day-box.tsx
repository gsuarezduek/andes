import { formatArs } from "@/lib/contract";
import { priceOptionLabel, quotePriceOptions, type PaymentPriceAdjustment } from "@/lib/quote-price-options";
import { longRentalLabel, type LongRentalTier } from "@/lib/long-rental-discount";

/** Precio por día de un presupuesto (total ÷ días completos), destacado
 *  para poder decírselo al cliente de un vistazo. Compartido por el alta y
 *  el detalle. `extra` (horas extra + su importe, parte del sugerido) es
 *  solo informativo — no se recalcula si el total se edita a mano. */
export function PerDayBox({
  perDay,
  days,
  extra,
  delivery,
}: {
  perDay: number;
  days: number;
  extra?: { hours: number; amount: number } | null;
  /** Traslado y extras, y el total con ellos (solo si hay alguno). */
  delivery?: { fee: number; extras?: number; total: number } | null;
}) {
  return (
    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
      <p className="text-xs text-foreground/60">Precio por día</p>
      <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatArs(perDay)}</p>
      <p className="text-xs text-foreground/50">
        {days} día{days === 1 ? "" : "s"}
        {extra && extra.hours > 0
          ? ` + ${extra.hours} hora${extra.hours === 1 ? "" : "s"} extra (${formatArs(extra.amount)})`
          : ""}
      </p>
      {delivery ? <DeliveryNote fee={delivery.fee} extras={delivery.extras ?? 0} total={delivery.total} /> : null}
    </div>
  );
}

function DeliveryNote({ fee, extras = 0, total }: { fee: number; extras?: number; total?: number }) {
  const parts = [fee > 0 ? `traslado de ${formatArs(fee)}` : null, extras > 0 ? `extras por ${formatArs(extras)}` : null]
    .filter(Boolean)
    .join(" y ");
  return (
    <p className="mt-1 text-xs text-foreground/60">
      {total != null ? `Total ${formatArs(total)} · incluye ${parts}` : `Los totales incluyen ${parts} (a precio de lista)`}
    </p>
  );
}

/** Precio del presupuesto según la forma de pago (descuentos de VikRentCar,
 *  ver `quotePriceOptions`): primero el precio con descuento, aclarando con
 *  qué medios, y después el de lista para el resto. Sin descuentos cargados,
 *  el mismo `PerDayBox` de siempre. `total` es el de lista. */
export function QuotePriceBox({
  total,
  days,
  adjustments,
  extra,
  deliveryFee = 0,
  extrasTotal = 0,
  longRentalTiers = [],
}: {
  total: number;
  days: number;
  adjustments: PaymentPriceAdjustment[];
  extra?: { hours: number; amount: number } | null;
  /** Traslado (lugar de retiro/devolución): entra en el total de cada forma
   *  de pago, con su descuento; el precio por día es solo el del auto. */
  deliveryFee?: number;
  /** Extras de la web (v230): igual que el traslado, entran en el total con el descuento del medio de pago. */
  extrasTotal?: number;
  /** Tramos de descuento por alquiler largo: ya aplicados en cada opción. */
  longRentalTiers?: LongRentalTier[];
}) {
  const charges = deliveryFee + extrasTotal;
  const options = quotePriceOptions(total, days, adjustments, charges, longRentalTiers);
  const longRental = options[0]?.longRental ?? null;
  const longNote = longRental ? (
    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">🏷️ {longRentalLabel(longRental)} (ya aplicado)</p>
  ) : null;
  if (options.length <= 1) {
    const option = options[0];
    return option?.perDay != null ? (
      <div className="flex flex-col gap-1.5">
        <PerDayBox
          perDay={option.perDay}
          days={days}
          extra={extra}
          delivery={charges > 0 ? { fee: deliveryFee, extras: extrasTotal, total: option.total } : null}
        />
        {longNote}
      </div>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
      <p className="text-xs text-foreground/60">Precio por día según forma de pago</p>
      {longNote}
      {options.map((o) => {
        const label = priceOptionLabel(o);
        const highlight = o.kind === "discount";
        return (
          <div key={`${o.kind}-${o.adjustmentLabel}`}>
            <p
              className={
                highlight
                  ? "text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400"
                  : "text-lg font-semibold tabular-nums text-foreground/80"
              }
            >
              {o.perDay != null ? formatArs(o.perDay) : "—"}
              <span className="ml-1 text-xs font-normal text-foreground/50">por día</span>
            </p>
            <p className="text-xs text-foreground/60">
              {label.charAt(0).toUpperCase()}
              {label.slice(1)} · Total {formatArs(o.total)}
            </p>
          </div>
        );
      })}
      <p className="text-xs text-foreground/50">
        {days} día{days === 1 ? "" : "s"}
        {extra && extra.hours > 0
          ? ` + ${extra.hours} hora${extra.hours === 1 ? "" : "s"} extra (${formatArs(extra.amount)}, a precio de lista)`
          : ""}
      </p>
      {charges > 0 ? <DeliveryNote fee={deliveryFee} extras={extrasTotal} /> : null}
    </div>
  );
}
