import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { DayRates } from "./day-rate";

/**
 * Temporadas y precio de 1 día de cada modelo de la web, para `currentDayRate`
 * y los cotizadores (v292). `cache`: dentro de un mismo render, la pantalla y
 * sus catálogos usan exactamente las mismas filas.
 */
export const getDayRates = cache(async (): Promise<DayRates> => {
  const [seasons, rates] = await Promise.all([
    prisma.seasonRate.findMany({
      select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true },
    }),
    prisma.wpCarRate.findMany({ where: { days: 1 }, select: { wpCarId: true, cost: true } }),
  ]);
  return {
    seasonRows: seasons.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) })),
    baseByCar: new Map(rates.map((r) => [r.wpCarId, Number(r.cost)])),
  };
});
