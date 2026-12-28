import "server-only";
import { prisma } from "@/lib/prisma";
import { getDayRates } from "@/lib/day-rate-server";
import { getLocationCatalog } from "@/lib/location-catalog";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
import { getCashDiscount } from "@/lib/payment-discounts-server";
import { getLongRentalTiers } from "@/lib/long-rental-settings";
import type { RentalPriceCatalog, WebExtra } from "@/lib/rental-price";

/** Opcionales de la web (`WpOptional`) como extras de una reserva. */
export async function getWebExtras(): Promise<WebExtra[]> {
  const rows = await prisma.wpOptional.findMany({ orderBy: { wpId: "asc" } });
  return rows.map((o) => ({
    wpId: o.wpId,
    name: o.name,
    cost: o.cost != null ? Number(o.cost) : null,
    perDay: o.perDay,
    hasMany: o.hasMany,
  }));
}

/** Todo lo que necesita el alta de una reserva para precargar el precio (v206). */
export async function getRentalPriceCatalog(): Promise<RentalPriceCatalog> {
  const [dayRates, conditions, longRentalTiers, adjustments, location, extras, cashDiscount] = await Promise.all([
    getDayRates(),
    prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { extraHourPercent: true } }),
    getLongRentalTiers(),
    getPaymentPriceAdjustments(),
    getLocationCatalog(),
    getWebExtras(),
    // Solo efectivo: el descuento por transferencia ya viene de la web (`adjustments`).
    getCashDiscount(),
  ]);
  return {
    seasonRows: dayRates.seasonRows,
    extraHourPercent: conditions?.extraHourPercent ?? null,
    longRentalTiers,
    adjustments,
    location,
    extras,
    cashDiscounts: cashDiscount ? [cashDiscount] : [],
    now: new Date().toISOString(),
  };
}
