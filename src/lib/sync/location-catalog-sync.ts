import "server-only";
import { prisma } from "@/lib/prisma";
import type { BookingSource } from "./types";

/**
 * Guarda el catálogo de lugares y costos de traslado de VikRentCar (`/places`
 * del plugin, v1.10.0) para el presupuestador del Calendario. Se reemplaza
 * entero en cada corrida (tablas chicas, sin edición en Andes; mismo criterio
 * que `SeasonRate`). Sin dato (plugin viejo o grupo "Tarifa y temporadas"
 * apagado) no toca lo guardado.
 */
export async function syncLocationCatalog(src: BookingSource): Promise<void> {
  const data = await src.fetchLocationCatalog();
  if (!data) return;

  await prisma.$transaction([
    prisma.wpLocationFee.deleteMany({}),
    prisma.wpCarPlaces.deleteMany({}),
    prisma.wpPlace.deleteMany({}),
    prisma.wpPlace.createMany({
      data: data.places.map((p) => ({ id: p.id, name: p.name, ordering: p.ordering })),
      skipDuplicates: true,
    }),
    prisma.wpLocationFee.createMany({
      data: data.fees.map((f) => ({
        id: f.id,
        fromPlaceId: f.from,
        toPlaceId: f.to,
        daily: f.daily,
        cost: f.cost,
        taxPercent: f.taxPercent,
        invert: f.invert,
        anyOneway: f.anyOneway,
        losOverride: f.losOverride,
      })),
      skipDuplicates: true,
    }),
    prisma.wpCarPlaces.createMany({
      data: data.carPlaces.map((c) => ({ wpCarId: c.idcar, pickupPlaceIds: c.pickup, returnPlaceIds: c.return })),
      skipDuplicates: true,
    }),
  ]);
}
