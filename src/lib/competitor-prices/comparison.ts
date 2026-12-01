import "server-only";
import type { Currency, CompetitorPriceStatus, SyncResult } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCompetitorPriceSettings } from "./settings";
import { competitorPriceDelta } from "./display";
import { MANUAL_ADAPTER_KEY, cheapestManualPerCategory, latestManualPrice, type ManualCar } from "./manual";

export type ComparisonCell = {
  /** `manual` = precio por día cargado a mano (gana siempre sobre el scraping de la misma celda). */
  source: "manual" | "auto";
  price: number | null;
  currency: Currency | null;
  status: CompetitorPriceStatus;
  checkedAt: Date;
  sourceUrl: string | null;
  /** Solo en precios automáticos (la ventana cotizada). */
  pickupDate: Date | null;
  returnDate: Date | null;
  /** Solo en precios manuales: qué auto se tomó, quién lo cargó y la nota. */
  carLabel: string | null;
  createdByName: string | null;
  note: string | null;
};

export type ComparisonRow = {
  categoryId: string;
  categoryLabel: string;
  ourPrice: number | null;
  cells: Record<string, ComparisonCell>; // por competitorId
  /** % nuestro precio vs. promedio de competencia (solo ARS — nunca se mezclan monedas). */
  deltaPercent: number | null;
};

export type ComparisonData = {
  competitors: { id: string; name: string }[];
  rows: ComparisonRow[];
  offsetDays: number;
  offsetsAvailable: number[];
  lastRun: { finishedAt: Date; result: SyncResult | null } | null;
  /** Hay algún competidor activo con búsqueda automática (si no, no se muestran corridas ni ventanas de fecha). */
  hasAutomatic: boolean;
};

/** Offset válido más cercano al pedido (o el primero disponible si no matchea ninguno). */
export function normalizeOffsetDays(raw: number | undefined, available: number[]): number {
  if (available.length === 0) return 0;
  if (raw != null && available.includes(raw)) return raw;
  return available[0];
}

export async function getComparisonData(offsetDaysRaw?: number): Promise<ComparisonData> {
  const settings = await getCompetitorPriceSettings();
  const offsetDays = normalizeOffsetDays(offsetDaysRaw, settings.offsetsDays);

  const [competitors, categories, currentPrices, ourVehicles, lastRun, manualCars] = await Promise.all([
    prisma.competitor.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" } }),
    prisma.competitorCurrentPrice.findMany({
      where: { pickupOffsetDays: offsetDays },
      include: { priceCheck: true },
    }),
    prisma.vehicle.findMany({
      // "Nosotros" es la tarifa de la flota propia (dailyRate la trae el
      // sync de VikRentCar, que un auto de tercero nunca tiene mapeado).
      where: { ownership: "own", archivedAt: null, competitorCategoryId: { not: null }, dailyRate: { not: null } },
      select: { competitorCategoryId: true, dailyRate: true },
    }),
    prisma.competitorCheckRun.findFirst({
      where: { finishedAt: { not: null } },
      orderBy: { finishedAt: "desc" },
    }),
    prisma.competitorCar.findMany({
      where: { competitor: { active: true }, categoryId: { not: null } },
      select: {
        competitorId: true,
        label: true,
        categoryId: true,
        prices: { orderBy: { quotedAt: "desc" }, take: 1 },
      },
    }),
  ]);

  // "Nosotros" por categoría: promedio del dailyRate (ya viene de VikRentCar,
  // siempre ARS) de los vehículos propios mapeados a esa categoría.
  const ourByCategory = new Map<string, number[]>();
  for (const v of ourVehicles) {
    if (!v.competitorCategoryId || v.dailyRate == null) continue;
    const list = ourByCategory.get(v.competitorCategoryId) ?? [];
    list.push(Number(v.dailyRate));
    ourByCategory.set(v.competitorCategoryId, list);
  }

  const cellsByCategory = new Map<string, Map<string, ComparisonCell>>();
  for (const cp of currentPrices) {
    const byCompetitor = cellsByCategory.get(cp.categoryId) ?? new Map<string, ComparisonCell>();
    byCompetitor.set(cp.competitorId, {
      source: "auto",
      price: cp.priceCheck.price != null ? Number(cp.priceCheck.price) : null,
      currency: cp.priceCheck.currency,
      status: cp.priceCheck.status,
      checkedAt: cp.priceCheck.checkedAt,
      sourceUrl: cp.priceCheck.sourceUrl,
      pickupDate: cp.priceCheck.pickupDate,
      returnDate: cp.priceCheck.returnDate,
      carLabel: cp.priceCheck.rawLabel,
      createdByName: null,
      note: null,
    });
    cellsByCategory.set(cp.categoryId, byCompetitor);
  }

  // Precios manuales: por competidor, el auto más barato de cada categoría.
  // Pisan al precio automático de la misma celda — lo cargó una persona, y
  // un precio por día manual vale igual para cualquier ventana de fecha.
  const manualByCompetitor = new Map<string, ManualCar[]>();
  for (const car of manualCars) {
    const latest = latestManualPrice(car.prices);
    const list = manualByCompetitor.get(car.competitorId) ?? [];
    list.push({
      label: car.label,
      categoryId: car.categoryId,
      current: latest
        ? {
            dailyPrice: Number(latest.dailyPrice),
            currency: latest.currency,
            quotedAt: latest.quotedAt,
            createdByName: latest.createdByName,
            note: latest.note,
          }
        : null,
    });
    manualByCompetitor.set(car.competitorId, list);
  }
  for (const [competitorId, cars] of manualByCompetitor) {
    for (const [categoryId, car] of cheapestManualPerCategory(cars)) {
      const byCompetitor = cellsByCategory.get(categoryId) ?? new Map<string, ComparisonCell>();
      byCompetitor.set(competitorId, {
        source: "manual",
        price: car.current.dailyPrice,
        currency: car.current.currency,
        status: "verified",
        checkedAt: car.current.quotedAt,
        sourceUrl: null,
        pickupDate: null,
        returnDate: null,
        carLabel: car.label,
        createdByName: car.current.createdByName,
        note: car.current.note,
      });
      cellsByCategory.set(categoryId, byCompetitor);
    }
  }

  const rows: ComparisonRow[] = categories.map((cat) => {
    const ourList = ourByCategory.get(cat.id) ?? [];
    const ourPrice = ourList.length > 0 ? ourList.reduce((a, b) => a + b, 0) / ourList.length : null;
    const cellsMap = cellsByCategory.get(cat.id) ?? new Map<string, ComparisonCell>();
    // Solo ARS para el promedio/delta — nunca se mezclan monedas (mismo
    // criterio que el resto de la app, ver src/lib/currency.ts).
    const competitorArsPrices = [...cellsMap.values()]
      .filter((c) => c.currency === "ars" && c.price != null)
      .map((c) => c.price as number);
    return {
      categoryId: cat.id,
      categoryLabel: cat.label,
      ourPrice,
      cells: Object.fromEntries(cellsMap),
      deltaPercent: competitorPriceDelta(ourPrice, competitorArsPrices),
    };
  });

  return {
    competitors: competitors.map((c) => ({ id: c.id, name: c.name })),
    rows,
    offsetDays,
    offsetsAvailable: settings.offsetsDays,
    lastRun: lastRun ? { finishedAt: lastRun.finishedAt as Date, result: lastRun.result } : null,
    hasAutomatic: competitors.some((c) => c.adapterKey !== MANUAL_ADAPTER_KEY),
  };
}
