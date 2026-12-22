import "server-only";
import { prisma } from "@/lib/prisma";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { formatDateInput } from "@/lib/datetime";
import { getPricingFx } from "./fx-server";
import { WEB_NOTICE_DAYS_DEFAULT } from "./web-fx";
import type { QuoteUsdPricing } from "./quote";

/**
 * Precios en USD, calendario de categorías y dólar de precios para el
 * presupuestador del Calendario (v275). Los fines de semana largos, solo de
 * hoy en adelante (un presupuesto no arranca en el pasado).
 */
export async function getQuoteUsdPricing(): Promise<QuoteUsdPricing> {
  const todayKey = formatDateInput(new Date());
  const [prices, years, specialDays, fx, settings] = await Promise.all([
    prisma.pricingModelPrice.findMany(),
    prisma.pricingYear.findMany({ select: { year: true, highMonths: true } }),
    prisma.pricingSpecialDay.findMany({
      where: { date: { gte: keyToDate(todayKey) } },
      select: { date: true },
    }),
    getPricingFx(),
    prisma.pricingFxSettings.findUnique({ where: { id: 1 }, select: { webNoticeDays: true } }),
  ]);
  return {
    rate: fx.rate,
    noticeDays: settings?.webNoticeDays ?? WEB_NOTICE_DAYS_DEFAULT,
    todayKey,
    pricesByCar: Object.fromEntries(
      prices.map((p) => [
        p.wpCarId,
        { lowBase: p.lowBase, lowSpecial: p.lowSpecial, highBase: p.highBase, highSpecial: p.highSpecial },
      ]),
    ),
    highMonthsByYear: Object.fromEntries(years.map((y) => [y.year, y.highMonths])),
    specialDays: specialDays.map((d) => dateToKey(d.date)),
  };
}
