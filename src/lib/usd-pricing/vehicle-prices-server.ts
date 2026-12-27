import "server-only";
import { prisma } from "@/lib/prisma";
import { currentDayRate, type RatedVehicle } from "@/lib/day-rate";
import { getDayRates } from "@/lib/day-rate-server";
import { formatDateInput } from "@/lib/datetime";
import { dateToKey } from "@/lib/rooms/dates";
import { getPricingFx } from "./fx-server";
import { publishedInputs, sameInputs, type PublishStatus, type PublishedInputs } from "./publish";
import { vehiclePricesView, type VehiclePricesView } from "./vehicle-prices";

/** Precios de un auto propio para su ficha (v292). null si no está vinculado a un modelo de la web. */
export async function getVehiclePrices(vehicle: RatedVehicle, now: Date): Promise<VehiclePricesView | null> {
  const { wpCarId } = vehicle;
  if (wpCarId == null) return null;
  const [dayRates, loaded, years, specialDays, fx, publish] = await Promise.all([
    getDayRates(),
    prisma.pricingModelPrice.findUnique({ where: { wpCarId } }),
    prisma.pricingYear.findMany({ select: { year: true, highMonths: true } }),
    prisma.pricingSpecialDay.findMany({ select: { date: true, label: true } }),
    getPricingFx(),
    prisma.pricingPublish.findUnique({ where: { id: 1 }, select: { enabled: true, status: true, rate: true, inputs: true } }),
  ]);
  const inputs = (publish?.inputs as unknown as PublishedInputs | null) ?? null;
  const calendar = publishedInputs([], years, specialDays.map((d) => ({ key: dateToKey(d.date), label: d.label })));
  return vehiclePricesView({
    wpCarId,
    todayKey: formatDateInput(now),
    today: currentDayRate(vehicle, dayRates, now),
    loaded,
    calendarChanged: inputs != null && !sameInputs({ ...inputs, prices: {} }, calendar),
    currentRate: fx.rate,
    publish: publish && {
      enabled: publish.enabled,
      status: publish.status as PublishStatus,
      rate: publish.rate != null ? Number(publish.rate) : null,
      inputs,
    },
  });
}
