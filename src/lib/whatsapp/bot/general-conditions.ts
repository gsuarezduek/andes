import "server-only";
import { prisma } from "@/lib/prisma";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { deductibleConditions, deductiblesFor } from "@/lib/contract";
import type { GeneralConditions } from "@/lib/condition-lines";
import { getLocationCatalog } from "@/lib/location-catalog";
import { airportDeliveryFees, cardSurcharge, hotelDeliveryFees } from "@/lib/whatsapp/template-values";

/**
 * Condiciones económicas generales para el prompt del bot (Configuración →
 * Condiciones), con la franquicia de camionetas aparte y los modelos que son
 * camioneta — el bot habla de toda la flota y no sabe por sí solo que, por
 * ejemplo, la Spin cuenta como camioneta. Lo usan el bot real y el Playground.
 * Pack de km, hora extra, recargo con tarjeta, hotel y aeropuerto salen de las mismas
 * funciones que las variables de las plantillas rápidas (fuente única).
 */
export async function getBotGeneralConditions(): Promise<GeneralConditions | null> {
  const [conditions, trucks, catalog, wpMethods] = await Promise.all([
    prisma.conditionSettings.findUnique({ where: { id: 1 } }),
    prisma.vehicle.findMany({
      where: { isTruck: true, archivedAt: null },
      select: { brand: true, model: true },
      orderBy: [{ brand: "asc" }, { model: "asc" }],
    }),
    getLocationCatalog(),
    prisma.wpPaymentMethod.findMany({ select: { name: true, active: true, priceAdjustmentValue: true, priceAdjustmentUnit: true } }),
  ]);
  if (!conditions) return null;
  const deductibles = deductibleConditions(conditions);
  const truck = deductiblesFor(true, deductibles);
  return {
    kmPerDay: conditions.kmPerDay,
    extraKmRate: conditions.extraKmRate != null ? Number(conditions.extraKmRate) : null,
    deductible: deductibles.deductible,
    deductibleReduced: deductibles.deductibleReduced,
    truck: { ...truck, models: [...new Set(trucks.map((v) => vehicleBrandModel(v)))] },
    kmPack: {
      car: conditions.kmPackPrice != null ? Number(conditions.kmPackPrice) : null,
      truck: conditions.kmPackPriceTruck != null ? Number(conditions.kmPackPriceTruck) : null,
    },
    extraHourPercent: conditions.extraHourPercent,
    cardSurcharge:
      cardSurcharge(
        wpMethods.map((m) => ({ ...m, priceAdjustmentValue: m.priceAdjustmentValue != null ? Number(m.priceAdjustmentValue) : null })),
      )?.text ?? null,
    hotelDelivery: hotelDeliveryFees(catalog),
    airportDelivery: airportDeliveryFees(catalog),
  };
}
