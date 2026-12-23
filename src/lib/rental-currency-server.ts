import "server-only";
import type { Rental } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import type { ContractPricing } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { quoteDaysBreakdown } from "@/lib/quote-estimate";
import { getPricingFx, pricingRateAt } from "@/lib/usd-pricing/fx-server";
import { getQuoteUsdPricing } from "@/lib/usd-pricing/quote-server";
import { estimateQuoteTotalUsd, quotePricingCalendar } from "@/lib/usd-pricing/quote";
import { convertPricingToArs, convertPricingToUsd, type CurrencyConversion } from "@/lib/rental-currency";

type CurrencySource = Pick<Rental, "pricing" | "bookingTotal" | "startAt" | "endAt">;

/**
 * Dólar de precios del día de cada pago ya cargado (por `cashMovementId`, la
 * fecha del movimiento de Caja). Una línea sin movimiento usa el de hoy.
 */
async function lineRates(pricing: ContractPricing | null): Promise<Map<string, number>> {
  const ids = (pricing?.payments ?? []).flatMap((p) => (p.cashMovementId ? [p.cashMovementId] : []));
  if (ids.length === 0) return new Map();
  const movements = await prisma.cashMovement.findMany({
    where: { id: { in: ids } },
    select: { id: true, createdAt: true },
  });
  const byDay = new Map<string, number | null>();
  const out = new Map<string, number>();
  for (const m of movements) {
    const day = formatDateInput(m.createdAt);
    if (!byDay.has(day)) byDay.set(day, await pricingRateAt(m.createdAt));
    const rate = byDay.get(day);
    if (rate != null) out.set(m.id, rate);
  }
  return out;
}

/**
 * Pasa la reserva a `to` con el dólar de precios de hoy (v277). `total` = el
 * total a mano en la moneda nueva. Lo usan la pestaña «Moneda» (vista previa)
 * y la acción que guarda: la misma cuenta en los dos.
 */
export async function planRentalCurrencyChange(
  rental: CurrencySource,
  to: Currency,
  total?: number | null,
): Promise<CurrencyConversion & { rate: number | null }> {
  const fx = await getPricingFx();
  const rate = fx.rate;
  if (rate == null) return { error: "No hay dólar de precios: cargalo en Vehículos → Tarifas → Precios en USD.", rate };
  const pricing = rental.pricing as ContractPricing | null;
  const input = {
    pricing,
    bookingTotal: rental.bookingTotal != null ? Number(rental.bookingTotal) : null,
    rate,
    total,
  };
  if (to === "usd") {
    const rates = await lineRates(pricing);
    return { ...convertPricingToUsd({ ...input, lineRate: (l) => (l.cashMovementId ? (rates.get(l.cashMovementId) ?? null) : null) }), rate };
  }
  return { ...convertPricingToArs(input), rate };
}

/**
 * Alquiler con los precios en USD de Tarifas (v267) para el modelo y las
 * fechas de la reserva, sin extras. Null si al modelo o a algún día le falta
 * precio, o si el auto no es de la web.
 */
export async function usdListRent(
  rental: Pick<Rental, "startAt" | "endAt"> & { vehicle: { wpCarId: number | null } | null },
  extraHourPercent: number | null,
): Promise<number | null> {
  const wpCarId = rental.vehicle?.wpCarId;
  if (wpCarId == null) return null;
  const usd = await getQuoteUsdPricing();
  const estimate = estimateQuoteTotalUsd(
    usd.pricesByCar[wpCarId],
    formatDateInput(rental.startAt),
    quoteDaysBreakdown(rental.startAt, rental.endAt, extraHourPercent),
    extraHourPercent,
    quotePricingCalendar(usd),
  );
  return estimate?.total ?? null;
}
