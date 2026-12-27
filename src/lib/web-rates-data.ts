import "server-only";
import { prisma } from "@/lib/prisma";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { getLongRentalTiers } from "@/lib/long-rental-settings";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
import { currentDayRate } from "@/lib/day-rate";
import type { RateModel } from "@/lib/web-rates";
import type { SeasonRateRow } from "@/lib/season-days";
import type { LongRentalTier } from "@/lib/long-rental-discount";

export type WebRatesData = {
  models: RateModel[];
  seasonRows: SeasonRateRow[];
  longRentalTiers: LongRentalTier[];
  /** Descuentos por medio de pago de la web (−5 % transferencia…), sobre el total. */
  paymentDiscounts: { name: string; percent: number }[];
  /** Hay tabla de precios por días de la web (andes-sync ≥ 1.16.0). */
  hasWebTable: boolean;
  /** Última vez que el sync trajo las tarifas. */
  syncedAt: Date | null;
};

/** Vehículos → Tarifas (v220): un renglón por modelo de la web con unidades propias activas. */
export async function getWebRatesData(): Promise<WebRatesData> {
  const [vehicles, rates, seasons, longRentalTiers, adjustments] = await Promise.all([
    prisma.vehicle.findMany({
      where: { ownership: "own", archivedAt: null, wpCarId: { not: null } },
      select: { wpCarId: true, brand: true, model: true, isTruck: true, dailyRate: true, dailyRateUpdatedAt: true },
      orderBy: [{ brand: "asc" }, { model: "asc" }],
    }),
    prisma.wpCarRate.findMany({ orderBy: [{ wpCarId: "asc" }, { days: "asc" }] }),
    prisma.seasonRate.findMany({ select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true } }),
    getLongRentalTiers(),
    getPaymentPriceAdjustments(),
  ]);

  const table = new Map<number, [number, number][]>();
  for (const r of rates) {
    const list = table.get(r.wpCarId) ?? [];
    list.push([r.days, Number(r.cost)]);
    table.set(r.wpCarId, list);
  }

  const seasonRows = seasons.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) }));
  const dayRates = { seasonRows, baseByCar: new Map(rates.filter((r) => r.days === 1).map((r) => [r.wpCarId, Number(r.cost)])) };
  const now = new Date();

  const byCar = new Map<number, RateModel>();
  let syncedAt: Date | null = null;
  for (const v of vehicles) {
    const wpCarId = v.wpCarId!;
    if (v.dailyRateUpdatedAt && (!syncedAt || v.dailyRateUpdatedAt > syncedAt)) syncedAt = v.dailyRateUpdatedAt;
    const existing = byCar.get(wpCarId);
    if (existing) {
      existing.units += 1;
      if (existing.dailyRate == null) existing.dailyRate = currentDayRate(v, dayRates, now);
      continue;
    }
    byCar.set(wpCarId, {
      wpCarId,
      name: vehicleBrandModel(v),
      units: 1,
      isTruck: v.isTruck,
      dailyRate: currentDayRate(v, dayRates, now),
      webRates: table.get(wpCarId) ?? [],
    });
  }

  // Del más barato al más caro (precio de 1 día de la web, o el de la ficha).
  const oneDay = (m: RateModel) => m.webRates.find(([d]) => d === 1)?.[1] ?? m.dailyRate ?? Number.POSITIVE_INFINITY;
  const models = [...byCar.values()].sort((a, b) => oneDay(a) - oneDay(b) || a.name.localeCompare(b.name, "es"));

  const rateSync = rates.reduce<Date | null>((acc, r) => (!acc || r.syncedAt > acc ? r.syncedAt : acc), null);

  return {
    models,
    seasonRows,
    longRentalTiers,
    paymentDiscounts: adjustments
      .filter((a) => a.unit === "percent" && Number.isFinite(a.value) && a.value < 0)
      .map((a) => ({ name: a.name, percent: -a.value })),
    hasWebTable: rates.length > 0,
    syncedAt: rateSync ?? syncedAt,
  };
}
