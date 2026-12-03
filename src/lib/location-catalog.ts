import "server-only";
import { prisma } from "@/lib/prisma";
import type { LocationCatalog } from "@/lib/location-fees";

/** Catálogo de lugares y costos de traslado (sincronizado de VikRentCar) para
 *  el presupuestador. Vacío si el plugin todavía no lo mandó. */
export async function getLocationCatalog(): Promise<LocationCatalog> {
  const [places, fees, carPlaces] = await Promise.all([
    prisma.wpPlace.findMany({ orderBy: [{ ordering: "asc" }, { id: "asc" }] }),
    prisma.wpLocationFee.findMany({ orderBy: { id: "asc" } }),
    prisma.wpCarPlaces.findMany(),
  ]);
  return {
    places: places.map((p) => ({ id: p.id, name: p.name, ordering: p.ordering })),
    fees: fees.map((f) => ({
      id: f.id,
      fromPlaceId: f.fromPlaceId,
      toPlaceId: f.toPlaceId,
      daily: f.daily,
      cost: Number(f.cost),
      taxPercent: Number(f.taxPercent),
      invert: f.invert,
      anyOneway: f.anyOneway,
      losOverride: parseLosOverrideJson(f.losOverride),
    })),
    carPlaces: carPlaces.map((c) => ({
      wpCarId: c.wpCarId,
      pickupPlaceIds: c.pickupPlaceIds,
      returnPlaceIds: c.returnPlaceIds,
    })),
  };
}

function parseLosOverrideJson(v: unknown): { days: number; cost: number }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((o) => {
    const days = Number((o as { days?: unknown })?.days);
    const cost = Number((o as { cost?: unknown })?.cost);
    return Number.isInteger(days) && Number.isFinite(cost) ? [{ days, cost }] : [];
  });
}
