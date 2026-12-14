import "server-only";
import { prisma } from "@/lib/prisma";
import type { BookingSource, RawCar, RawCarRate, RawSeason } from "./types";
import { createBookingSource } from "./source";
import { computeDailyRate } from "./rates";
import { carAttributes } from "./car-attributes";

/**
 * Refresca la tarifa por día (referencia, 1 día) de cada modelo desde VikRentCar:
 * base de `dispcost` × ajuste de la temporada vigente hoy. Actualiza todas las
 * unidades (`vehicles`) con ese `wpCarId`. Solo actualiza (no crea) y solo cuando
 * el modelo tiene tarifa base cargada. Se corre en cada `runBookingSync`.
 *
 * Además persiste las temporadas crudas en `SeasonRate` (se borran y se
 * recrean enteras en cada corrida — no hay id propio del lado de WP para
 * upsert, y es una tabla chica). Antes se calculaban y se descartaban; ahora
 * el Calendario las usa para marcar los días con un incremento vigente.
 *
 * Y los precios por cantidad de días (`WpCarRate`, v220, plugin v1.16.0) para
 * Vehículos → Tarifas: se reemplazan enteros; sin dato (plugin viejo o grupo
 * apagado) no se toca lo guardado.
 */
export async function syncCarRates(
  source?: BookingSource,
): Promise<{ updated: number; models: number }> {
  const src = source ?? createBookingSource();
  let cars: RawCar[];
  let seasons: RawSeason[];
  let rates: RawCarRate[] | null;
  try {
    [cars, seasons, rates] = await Promise.all([
      src.fetchCars(),
      src.fetchSeasons(),
      src.fetchRates ? src.fetchRates() : Promise.resolve(null),
    ]);
  } finally {
    // Solo cerramos si creamos la fuente acá (si viene de runBookingSync, la
    // cierra el llamador).
    if (!source) await src.close?.();
  }

  const now = new Date();
  let updated = 0;
  for (const car of cars) {
    // Caja y SUV (v156): solo si el plugin los informa (v1.11.0+).
    const attrs = carAttributes(car);
    if (attrs.transmission !== undefined || attrs.isSuv !== undefined) {
      await prisma.vehicle.updateMany({ where: { wpCarId: car.id }, data: attrs });
    }
    const rate = computeDailyRate(car.baseDailyRate, seasons, car.id, now);
    if (rate == null) continue;
    const res = await prisma.vehicle.updateMany({
      where: { wpCarId: car.id },
      data: { dailyRate: rate, dailyRateUpdatedAt: now },
    });
    updated += res.count;
  }

  await prisma.$transaction([
    prisma.seasonRate.deleteMany({}),
    ...(seasons.length > 0
      ? [
          prisma.seasonRate.createMany({
            data: seasons.map((s) => ({
              fromSeconds: s.from,
              toSeconds: s.to,
              year: s.year,
              diffPercent: s.diffPercent,
              carIds: s.idcars,
            })),
          }),
        ]
      : []),
  ]);

  if (rates) {
    // Una fila por (modelo, días): el plugin ya agrupa, pero por las dudas.
    const unique = new Map<string, RawCarRate>();
    for (const r of rates) {
      if (Number.isInteger(r.idcar) && Number.isInteger(r.days) && r.days > 0 && Number.isFinite(r.cost)) {
        unique.set(`${r.idcar}:${r.days}`, r);
      }
    }
    await prisma.$transaction([
      prisma.wpCarRate.deleteMany({}),
      ...(unique.size > 0
        ? [
            prisma.wpCarRate.createMany({
              data: [...unique.values()].map((r) => ({ wpCarId: r.idcar, days: r.days, cost: r.cost })),
            }),
          ]
        : []),
    ]);
  }

  return { updated, models: cars.length };
}
