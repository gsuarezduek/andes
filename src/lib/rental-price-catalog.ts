import "server-only";
import { prisma } from "@/lib/prisma";
import { getLocationCatalog } from "@/lib/location-catalog";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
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
  const [seasonRates, conditions, longRentalTiers, adjustments, location, extras, cashMethods] = await Promise.all([
    prisma.seasonRate.findMany({ select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true } }),
    prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { extraHourPercent: true } }),
    getLongRentalTiers(),
    getPaymentPriceAdjustments(),
    getLocationCatalog(),
    getWebExtras(),
    // Solo se muestra el nombre del medio, pero igual sin cuentas "Solo Finanzas" ni Bitcoin.
    prisma.paymentMethod.findMany({
      where: { optionalDiscountPercent: { gt: 0 }, active: true, ownership: "own", financeOnly: false, isBitcoin: false },
      select: { name: true, optionalDiscountPercent: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    seasonRows: seasonRates.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) })),
    extraHourPercent: conditions?.extraHourPercent ?? null,
    longRentalTiers,
    adjustments,
    location,
    extras,
    cashDiscounts: cashMethods.map((m) => ({ name: m.name, percent: Number(m.optionalDiscountPercent) })),
    now: new Date().toISOString(),
  };
}
