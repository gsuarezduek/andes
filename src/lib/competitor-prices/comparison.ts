import "server-only";
import type { Currency, CompetitorPriceStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { dateToKey } from "@/lib/rooms/dates";
import { getCompetitorPriceSettings } from "./settings";
import { competitorPriceDelta } from "./display";
import {
  AUTOMATIC_PRICES_ENABLED,
  MANUAL_ADAPTER_KEY,
  addDaysToKey,
  cheapestManualPerCategory,
  isStalePrice,
  pickPriceForTarget,
  type ManualCar,
  type ManualPrice,
} from "./manual";

export type ComparisonCell = {
  /** `manual` = cargado a mano (gana siempre sobre el automático de la misma celda). */
  source: "manual" | "auto";
  /** Precio por día. */
  price: number | null;
  currency: Currency | null;
  status: CompetitorPriceStatus;
  /** Cuándo se cotizó (manual) o se consultó (automático). */
  checkedAt: Date;
  /** Cotizado hace más de `staleDays` días. */
  stale: boolean;
  sourceUrl: string | null;
  /** "YYYY-MM-DD" del alquiler cotizado (null en precios manuales viejos sin fechas). */
  pickupDate: string | null;
  returnDate: string | null;
  totalPrice: number | null;
  days: number | null;
  /** Qué auto se tomó, quién lo cargó y la nota (manual). */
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
  /** "YYYY-MM-DD": la fecha de retiro que representa la vista elegida (hoy + offset). */
  targetKey: string;
  toleranceDays: number;
  staleDays: number;
  /** Hay algún competidor activo con búsqueda automática y la búsqueda está habilitada. */
  hasAutomatic: boolean;
};

/** Offset válido más cercano al pedido (o el primero disponible si no matchea ninguno). */
export function normalizeOffsetDays(raw: number | undefined, available: number[]): number {
  if (available.length === 0) return 0;
  if (raw != null && available.includes(raw)) return raw;
  return available[0];
}

export async function getComparisonData(offsetDaysRaw?: number, now = new Date()): Promise<ComparisonData> {
  const settings = await getCompetitorPriceSettings();
  const offsetDays = normalizeOffsetDays(offsetDaysRaw, settings.offsetsDays);
  const targetKey = addDaysToKey(formatDateInput(now), offsetDays);

  const [competitors, categories, currentPrices, ourVehicles, manualCars] = await Promise.all([
    prisma.competitor.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" } }),
    AUTOMATIC_PRICES_ENABLED
      ? prisma.competitorCurrentPrice.findMany({
          where: { pickupOffsetDays: offsetDays },
          include: { priceCheck: true },
        })
      : Promise.resolve([]),
    prisma.vehicle.findMany({
      // "Nosotros" es la tarifa de la flota propia (dailyRate la trae el
      // sync de VikRentCar, que un auto de tercero nunca tiene mapeado).
      where: { ownership: "own", archivedAt: null, competitorCategoryId: { not: null }, dailyRate: { not: null } },
      select: { competitorCategoryId: true, dailyRate: true },
    }),
    prisma.competitorCar.findMany({
      where: { competitor: { active: true } },
      select: {
        competitorId: true,
        label: true,
        categoryId: true,
        prices: { orderBy: { quotedAt: "desc" }, take: 100 },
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
      stale: isStalePrice(cp.priceCheck.checkedAt, now, settings.stalePriceDays),
      sourceUrl: cp.priceCheck.sourceUrl,
      pickupDate: formatDateInput(cp.priceCheck.pickupDate),
      returnDate: formatDateInput(cp.priceCheck.returnDate),
      totalPrice: null,
      days: cp.priceCheck.days,
      carLabel: cp.priceCheck.rawLabel,
      createdByName: null,
      note: null,
    });
    cellsByCategory.set(cp.categoryId, byCompetitor);
  }

  // Precios manuales: por auto, el que corresponde a esta vista (retiro más
  // cercano a la fecha objetivo, con tolerancia); por competidor y categoría,
  // el auto más barato. Pisan al precio automático de la misma celda.
  const manualByCompetitor = new Map<string, ManualCar[]>();
  const competitorsWithCars = new Set<string>();
  for (const car of manualCars) {
    competitorsWithCars.add(car.competitorId);
    const prices: ManualPrice[] = car.prices.map((p) => ({
      dailyPrice: Number(p.dailyPrice),
      currency: p.currency,
      quotedAt: p.quotedAt,
      createdByName: p.createdByName,
      note: p.note,
      pickupDate: p.pickupDate ? dateToKey(p.pickupDate) : null,
      returnDate: p.returnDate ? dateToKey(p.returnDate) : null,
      totalPrice: p.totalPrice != null ? Number(p.totalPrice) : null,
      days: p.days,
      quoteUrl: p.quoteUrl,
    }));
    const list = manualByCompetitor.get(car.competitorId) ?? [];
    list.push({
      label: car.label,
      categoryId: car.categoryId,
      current: pickPriceForTarget(prices, { targetKey, offsetDays, toleranceDays: settings.dateToleranceDays }),
    });
    manualByCompetitor.set(car.competitorId, list);
  }
  for (const [competitorId, cars] of manualByCompetitor) {
    for (const [categoryId, car] of cheapestManualPerCategory(cars)) {
      const byCompetitor = cellsByCategory.get(categoryId) ?? new Map<string, ComparisonCell>();
      const p = car.current;
      byCompetitor.set(competitorId, {
        source: "manual",
        price: p.dailyPrice,
        currency: p.currency,
        status: "verified",
        checkedAt: p.quotedAt,
        stale: isStalePrice(p.quotedAt, now, settings.stalePriceDays),
        sourceUrl: p.quoteUrl ?? null,
        pickupDate: p.pickupDate ?? null,
        returnDate: p.returnDate ?? null,
        totalPrice: p.totalPrice ?? null,
        days: p.days ?? null,
        carLabel: car.label,
        createdByName: p.createdByName,
        note: p.note,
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

  const hasAutomatic =
    AUTOMATIC_PRICES_ENABLED && competitors.some((c) => c.adapterKey !== MANUAL_ADAPTER_KEY);
  // Columnas: con la búsqueda automática apagada, solo los competidores que
  // tienen autos cargados a mano (los demás serían una columna de "—" fija).
  const visibleCompetitors = hasAutomatic ? competitors : competitors.filter((c) => competitorsWithCars.has(c.id));

  return {
    competitors: visibleCompetitors.map((c) => ({ id: c.id, name: c.name })),
    rows,
    offsetDays,
    offsetsAvailable: settings.offsetsDays,
    targetKey,
    toleranceDays: settings.dateToleranceDays,
    staleDays: settings.stalePriceDays,
    hasAutomatic,
  };
}
