/**
 * Precio de un presupuesto según la forma de pago. En la web, VikRentCar
 * aplica al total el descuento (o recargo) de cada método de pago
 * (`gpayments.charge`, traído por el sync a `WpPaymentMethod`): hoy, −5 % con
 * transferencia y cripto. Andes cotiza con la tarifa de lista, así que acá se
 * arma, a partir de ese total, el precio con cada ajuste: primero los
 * descuentos (aclarando con qué medios), después el precio de lista para el
 * resto de los medios.
 *
 * Pura y sin `server-only` a propósito: la usan el presupuestador del
 * Calendario (Client Component), el mensaje de WhatsApp y el bot.
 */
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { quotePricePerDay } from "@/lib/quote-estimate";
import { deliveryFeeToQuote } from "@/lib/location-fees";
import { longRentalLabel, longRentalTierFor, type LongRentalTier } from "@/lib/long-rental-discount";
import { discountAmountFor, discountValueLabel, type DiscountInput } from "@/lib/agreed-discount";

/** Descuento/recargo de un método de pago activo. `value` con signo: negativo = descuento. */
export type PaymentPriceAdjustment = { name: string; value: number; unit: "percent" | "fixed" };

export type QuotePriceOption = {
  /** `list` = precio de lista (sin ajuste), para el resto de los medios. */
  kind: "discount" | "list" | "charge";
  /** Medios de pago con este precio (vacío en el de lista). */
  methods: string[];
  /** "−5 %", "+3 %", "−$ 1.000"; null en el de lista. */
  adjustmentLabel: string | null;
  total: number;
  perDay: number | null;
  /** Descuento por alquiler largo ya aplicado en `total`/`perDay` (igual en todas las opciones), o null. */
  longRental: LongRentalTier | null;
  /** Descuento acordado del presupuesto (v249) ya aplicado, en pesos (0 = sin descuento). Igual en todas las opciones. */
  manualDiscount: number;
  /**
   * % de descuento del medio de pago, explícito (5 = −5 %), para que el bot y
   * las plantillas den el mismo número. null en el de lista, en los recargos
   * y en los ajustes de monto fijo.
   */
  paymentDiscountPercent: number | null;
};

function applyAdjustment(total: number, a: { value: number; unit: "percent" | "fixed" }): number {
  const adjusted = a.unit === "percent" ? total * (1 + a.value / 100) : total + a.value;
  return Math.max(0, Math.round(adjusted));
}

function adjustmentLabel(a: { value: number; unit: "percent" | "fixed" }, currency: Currency): string {
  const sign = a.value < 0 ? "−" : "+";
  const abs = Math.abs(a.value);
  return a.unit === "percent" ? `${sign}${abs.toLocaleString("es-AR")} %` : `${sign}${formatMoney(abs, currency)}`;
}

/**
 * Opciones de precio para un total de lista. Los medios con el mismo ajuste
 * van juntos; orden de menor a mayor precio (descuentos, lista, recargos).
 * Sin ajustes, una sola opción: el precio de lista.
 *
 * `deliveryFee` (traslado por lugar de retiro/devolución) entra en el total y
 * también recibe el descuento o recargo del medio de pago, como en la web
 * (VikRentCar ajusta el total de la orden, traslado incluido; decisión del
 * dueño). El precio por día es solo el del auto: el traslado no se prorratea.
 *
 * Los montos van en la moneda del presupuesto (`currency`, v275): un ajuste
 * de monto fijo tiene que venir ya en esa moneda (`adjustmentsIn`).
 */
export function quotePriceOptions(
  total: number,
  days: number,
  adjustments: PaymentPriceAdjustment[],
  deliveryFee = 0,
  longRentalTiers: LongRentalTier[] = [],
  discount: DiscountInput | null = null,
  currency: Currency = "ars",
): QuotePriceOption[] {
  // Alquiler largo: solo sobre el alquiler (no el traslado). Un ajuste
  // porcentual del medio de pago va después, sobre el alquiler ya rebajado,
  // como en la web (10 % y 5 % = 14,5 %; v222, antes se sumaban, v156).
  const longRental = longRentalTierFor(days, longRentalTiers);
  const longPct = longRental?.percent ?? 0;
  const groups = new Map<string, { value: number; unit: "percent" | "fixed"; methods: string[] }>();
  for (const a of adjustments) {
    if (!Number.isFinite(a.value) || a.value === 0) continue;
    const key = `${a.unit}:${a.value}`;
    const g = groups.get(key) ?? { value: a.value, unit: a.unit, methods: [] };
    if (!g.methods.includes(a.name)) g.methods.push(a.name);
    groups.set(key, g);
  }

  const feeList = Number.isFinite(deliveryFee) && deliveryFee > 0 ? deliveryFee : 0;
  const rentalListAfterLong = longPct > 0 ? total * (1 - longPct / 100) : total;
  // Descuento acordado (v249): sobre alquiler (ya con alquiler largo) +
  // traslado y extras, antes del ajuste del medio de pago. Se reparte en
  // proporción, así el precio por día del auto también baja.
  const subtotal = rentalListAfterLong + feeList;
  const manualDiscount = discountAmountFor(subtotal, discount);
  const keep = subtotal > 0 ? (subtotal - manualDiscount) / subtotal : 1;
  const fee = feeList * keep;
  const rentalAfterLong = rentalListAfterLong * keep;
  const options: QuotePriceOption[] = [...groups.values()].map((g) => {
    // El ajuste va una sola vez sobre el total con traslado (un monto fijo no
    // se cobra dos veces); el precio por día, sobre el alquiler solo.
    const rental =
      g.unit === "percent" ? Math.max(0, rentalAfterLong * (1 + g.value / 100)) : applyAdjustment(rentalAfterLong, g);
    const feeAdjusted = g.unit === "percent" ? fee * (1 + g.value / 100) : fee;
    return {
      kind: g.value < 0 ? "discount" : "charge",
      methods: g.methods,
      adjustmentLabel: adjustmentLabel(g, currency),
      total: Math.max(0, Math.round(rental + feeAdjusted)),
      perDay: quotePricePerDay(Math.round(rental), days),
      longRental,
      manualDiscount,
      paymentDiscountPercent: g.unit === "percent" && g.value < 0 ? -g.value : null,
    };
  });
  options.push({
    kind: "list",
    methods: [],
    adjustmentLabel: null,
    total: Math.round(rentalAfterLong + fee),
    perDay: quotePricePerDay(Math.round(rentalAfterLong), days),
    longRental,
    manualDiscount,
    paymentDiscountPercent: null,
  });

  const rank = { discount: 0, list: 1, charge: 2 } as const;
  return options.sort((a, b) => rank[a.kind] - rank[b.kind] || a.total - b.total);
}

/** "Transferencia Argentina, USDT o Bitcoin". */
export function joinMethods(methods: string[]): string {
  if (methods.length <= 1) return methods[0] ?? "";
  return `${methods.slice(0, -1).join(", ")} o ${methods[methods.length - 1]}`;
}

/** A quién aplica: "con Transferencia Argentina o Cripto (−5 %)" / "con otros medios de pago". */
export function priceOptionLabel(option: QuotePriceOption): string {
  if (option.kind === "list") return "con otros medios de pago";
  return `con ${joinMethods(option.methods)} (${option.adjustmentLabel})`;
}

/**
 * Una sola línea con todas las opciones, para un placeholder `{total}` o
 * `{precioDia}` de una plantilla de WhatsApp que no use `{precios}`:
 * "$ 202.350 con Transferencia o Cripto (−5 %) · $ 213.000 con otros medios de pago".
 */
export function formatPriceOptionsInline(
  options: QuotePriceOption[],
  field: "total" | "perDay",
  currency: Currency = "ars",
): string | null {
  const parts = options.flatMap((o) => {
    const amount = field === "total" ? o.total : o.perDay;
    if (amount == null) return [];
    const money = formatMoney(amount, currency);
    return [options.length > 1 ? `${money} ${priceOptionLabel(o)}` : money];
  });
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Bloque de precios del mensaje de WhatsApp (placeholder `{precios}`). */
export function formatPriceOptionsBlock(
  options: QuotePriceOption[],
  discount: DiscountInput | null = null,
  currency: Currency = "ars",
): string {
  const money = (n: number) => formatMoney(n, currency);
  const longRental = options[0]?.longRental;
  const longLine = [
    longRental ? `🏷️ ${longRentalLabel(longRental)} (ya aplicado)` : null,
    manualDiscountLine(options, discount, currency),
  ]
    .filter(Boolean)
    .join("\n") || null;
  if (options.length <= 1) {
    const o = options[0];
    if (!o) return "";
    return [longLine, o.perDay != null ? `💰 Precio por día: ${money(o.perDay)}` : null, `💵 Total: ${money(o.total)}`]
      .filter(Boolean)
      .join("\n");
  }
  const lines = options
    .map((o) => {
      const who = priceOptionLabel(o);
      const head = `${o.kind === "discount" ? "💰" : "💳"} ${who.charAt(0).toUpperCase()}${who.slice(1)}`;
      const perDay = o.perDay != null ? `${money(o.perDay)} por día · ` : "";
      return `${head}: ${perDay}Total ${money(o.total)}`;
    });
  return [longLine, ...lines].filter(Boolean).join("\n");
}

/**
 * Lugar y traslado del presupuesto, para encabezar el bloque `{precios}` del
 * mensaje de WhatsApp (así cualquier plantilla que use `{precios}` explica
 * por qué el total es más alto): "📍 Retiro y devolución: Aeropuerto…" y
 * "🚗 Traslado: $ 25.000 (incluido en el total)". Vacío sin lugar cargado.
 */
export function formatDeliveryLines(
  pickup: string | null,
  dropoff: string | null,
  fee: number,
  currency: Currency = "ars",
): string[] {
  const lines: string[] = [];
  if (pickup && dropoff) {
    lines.push(pickup === dropoff ? `📍 Retiro y devolución: ${pickup}` : `📍 Retiro: ${pickup} · Devolución: ${dropoff}`);
  } else if (pickup || dropoff) {
    lines.push(pickup ? `📍 Retiro: ${pickup}` : `📍 Devolución: ${dropoff}`);
  }
  if (fee > 0) lines.push(`🚗 Traslado: ${formatMoney(fee, currency)} (incluido en el total)`);
  else if (deliveryFeeToQuote(pickup, dropoff, fee)) lines.push("🚗 Traslado: a cotizar (no incluido en el total)");
  return lines;
}

/** «🏷️ Descuento −10 % (ya aplicado)» / «🏷️ Descuento de $ 20.000 (ya aplicado)» para el mensaje. null sin descuento. */
export function manualDiscountLine(
  options: QuotePriceOption[],
  discount: DiscountInput | null,
  currency: Currency = "ars",
): string | null {
  const amount = options[0]?.manualDiscount ?? 0;
  if (!discount || amount <= 0) return null;
  return discount.mode === "percent"
    ? `🏷️ Descuento ${discountValueLabel(discount)} (ya aplicado)`
    : `🏷️ Descuento de ${formatMoney(amount, currency)} (ya aplicado)`;
}
