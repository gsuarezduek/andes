import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { priceOptionLabel, quotePriceOptions, type PaymentPriceAdjustment } from "@/lib/quote-price-options";
import { longRentalLabel, type LongRentalTier } from "@/lib/long-rental-discount";
import { discountValueLabel, type DiscountInput } from "@/lib/agreed-discount";

/** Precio por día de un presupuesto (total ÷ días completos), destacado
 *  para poder decírselo al cliente de un vistazo. Compartido por el alta y
 *  el detalle. `extra` (horas extra + su importe, parte del sugerido) es
 *  solo informativo — no se recalcula si el total se edita a mano. */
export function PerDayBox({
  perDay,
  days,
  extra,
  delivery,
  currency = "ars",
}: {
  perDay: number;
  days: number;
  extra?: { hours: number; amount: number } | null;
  /** Traslado y extras, y el total con ellos (solo si hay alguno). */
  delivery?: { fee: number; extras?: number; total: number } | null;
  /** Moneda del presupuesto (v275). */
  currency?: Currency;
}) {
  const money = (n: number) => formatMoney(n, currency);
  return (
    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
      <p className="text-xs text-foreground/60">Precio por día</p>
      <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{money(perDay)}</p>
      <p className="text-xs text-foreground/50">
        {days} día{days === 1 ? "" : "s"}
        {extra && extra.hours > 0
          ? ` + ${extra.hours} hora${extra.hours === 1 ? "" : "s"} extra (${money(extra.amount)})`
          : ""}
      </p>
      {delivery ? (
        <DeliveryNote fee={delivery.fee} extras={delivery.extras ?? 0} total={delivery.total} currency={currency} />
      ) : null}
    </div>
  );
}

function DeliveryNote({
  fee,
  extras = 0,
  total,
  currency,
}: {
  fee: number;
  extras?: number;
  total?: number;
  currency: Currency;
}) {
  const money = (n: number) => formatMoney(n, currency);
  const parts = [fee > 0 ? `traslado de ${money(fee)}` : null, extras > 0 ? `extras por ${money(extras)}` : null]
    .filter(Boolean)
    .join(" y ");
  return (
    <p className="mt-1 text-xs text-foreground/60">
      {total != null ? `Total ${money(total)} · incluye ${parts}` : `Los totales incluyen ${parts} (a precio de lista)`}
    </p>
  );
}

/**
 * Campo del alquiler con el total a su lado (traslado y extras sumados, ya
 * con el descuento por alquiler largo, sin el del medio de pago). Así no
 * hace falta bajar al recuadro para saber cuánto da todo. Sin traslado ni
 * extras el campo ya es el total y va solo. `hint` va abajo de los dos, para
 * que las cajas queden alineadas.
 */
export function QuoteRentWithTotal({
  field,
  hint,
  rent,
  days,
  deliveryFee = 0,
  extrasTotal = 0,
  longRentalTiers = [],
  discount = null,
  currency = "ars",
}: {
  field: React.ReactNode;
  hint?: React.ReactNode;
  rent: number;
  days: number;
  deliveryFee?: number;
  extrasTotal?: number;
  longRentalTiers?: LongRentalTier[];
  /** Descuento acordado (v249): entra en el total de al lado. */
  discount?: DiscountInput | null;
  /** Moneda del presupuesto (v275). */
  currency?: Currency;
}) {
  const money = (n: number) => formatMoney(n, currency);
  const charges = (deliveryFee > 0 ? deliveryFee : 0) + (extrasTotal > 0 ? extrasTotal : 0);
  const hintNode = hint ? <p className="text-xs text-foreground/50">{hint}</p> : null;
  if (charges <= 0 && !(discount && discount.value > 0)) {
    return (
      <div className="flex flex-col gap-1.5">
        {field}
        {hintNode}
      </div>
    );
  }
  const option =
    Number.isFinite(rent) && rent > 0
      ? quotePriceOptions(rent, days, [], charges, longRentalTiers, discount, currency)[0]
      : null;
  const label = deliveryFee > 0 ? "Total con traslado" : extrasTotal > 0 ? "Total con extras" : "Total con descuento";
  const parts = [
    option?.longRental ? `alquiler −${option.longRental.percent.toLocaleString("es-AR")} % por alquiler largo` : "alquiler",
    deliveryFee > 0 ? `traslado ${money(deliveryFee)}` : null,
    extrasTotal > 0 ? `extras ${money(extrasTotal)}` : null,
  ].filter(Boolean);
  const discountNote = option && option.manualDiscount > 0 ? ` − descuento ${money(option.manualDiscount)}` : "";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 items-end gap-2">
        {field}
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-foreground/80">{label}</span>
          <div className="flex h-11 items-center rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {option ? money(option.total) : "—"}
          </div>
        </div>
      </div>
      {hintNode}
      {option ? (
        <p className="text-xs text-foreground/50">
          {parts.join(" + ")}
          {discountNote}. Antes del descuento por medio de pago.
        </p>
      ) : null}
    </div>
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
  discount = null,
  currency = "ars",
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
  /** Descuento acordado (v249): ya aplicado en cada opción. */
  discount?: DiscountInput | null;
  /** Moneda del presupuesto (v275): los ajustes de monto fijo ya vienen en esa moneda. */
  currency?: Currency;
}) {
  const money = (n: number) => formatMoney(n, currency);
  const charges = deliveryFee + extrasTotal;
  const options = quotePriceOptions(total, days, adjustments, charges, longRentalTiers, discount, currency);
  const longRental = options[0]?.longRental ?? null;
  const manualDiscount = options[0]?.manualDiscount ?? 0;
  const longNote =
    longRental || manualDiscount > 0 ? (
      <>
        {longRental ? (
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">🏷️ {longRentalLabel(longRental)} (ya aplicado)</p>
        ) : null}
        {discount && manualDiscount > 0 ? (
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            🏷️ Descuento {discount.mode === "percent" ? `${discountValueLabel(discount)}: ${money(manualDiscount)} menos` : `de ${money(manualDiscount)}`} (ya aplicado)
          </p>
        ) : null}
      </>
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
          currency={currency}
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
              {o.perDay != null ? money(o.perDay) : "—"}
              <span className="ml-1 text-xs font-normal text-foreground/50">por día</span>
            </p>
            <p className="text-xs text-foreground/60">
              {label.charAt(0).toUpperCase()}
              {label.slice(1)} · Total {money(o.total)}
            </p>
          </div>
        );
      })}
      <p className="text-xs text-foreground/50">
        {days} día{days === 1 ? "" : "s"}
        {extra && extra.hours > 0
          ? ` + ${extra.hours} hora${extra.hours === 1 ? "" : "s"} extra (${money(extra.amount)}, a precio de lista)`
          : ""}
      </p>
      {charges > 0 ? <DeliveryNote fee={deliveryFee} extras={extrasTotal} currency={currency} /> : null}
    </div>
  );
}
