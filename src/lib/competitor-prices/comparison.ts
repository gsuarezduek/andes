import "server-only";
import type { Currency, CompetitorPriceStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { getCompetitorPriceSettings } from "./settings";
import { competitorPriceDelta } from "./display";
import {
  AUTOMATIC_PRICES_ENABLED,
  MANUAL_ADAPTER_KEY,
  addDaysToKey,
  cheapestManualPerCategory,
  isStalePrice,
  pickPriceForTarget,
  stockoutWins,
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
  /** v135: id del CompetitorCarPrice o del CompetitorStockout (para corregir nota/link en el detalle). */
  recordId: string | null;
  /** "unavailable" = el competidor no tenía autos (sin precio, "Sin disp."). */
  availability: "available" | "limited" | "unavailable";
  /** Modelo realmente cotizado cuando difiere del auto del catálogo. */
  quotedModel: string | null;
  location: string | null;
};

export type ComparisonRow = {
  categoryId: string;
  categoryLabel: string;
  ourPrice: number | null;
  cells: Record<string, ComparisonCell>; // por competitorId
  /** % nuestro precio vs. promedio de competencia (solo ARS — nunca se mezclan monedas). */
  deltaPercent: number | null;
  /** Algún competidor cotizó en US$: el % no lo incluye y no hay alerta de diferencia. */
  hasUsd: boolean;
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

/** Lo que la Comparación necesita de la base (sin los precios automáticos). */
export type ComparisonSource = {
  competitors: { id: string; name: string; adapterKey: string }[];
  categories: { id: string; label: string }[];
  ourVehicles: { competitorCategoryId: string | null; dailyRate: Prisma.Decimal | number | null }[];
  manualCars: {
    competitorId: string;
    label: string;
    categoryId: string | null;
    prices: {
      id: string;
      dailyPrice: Prisma.Decimal | number;
      currency: Currency;
      quotedAt: Date;
      createdByName: string;
      note: string | null;
      pickupDate: Date | null;
      returnDate: Date | null;
      totalPrice: Prisma.Decimal | number | null;
      days: number | null;
      quoteUrl: string | null;
      availability: "available" | "limited";
      quotedModel: string | null;
      location: string | null;
    }[];
  }[];
  stockouts: {
    id: string;
    competitorId: string;
    categoryId: string | null;
    pickupDate: Date;
    returnDate: Date;
    days: number;
    carLabel: string | null;
    note: string | null;
    location: string | null;
    quoteUrl: string | null;
    quotedAt: Date;
    createdByName: string;
  }[];
};

/** Lee competidores activos, categorías, tarifas propias, autos con su historial y los "Sin disponibilidad" con retiro entre `fromKey` y `toKey`. */
export async function loadComparisonSource(range: { fromKey: string; toKey: string }): Promise<ComparisonSource> {
  const [competitors, categories, ourVehicles, manualCars, stockouts] = await Promise.all([
    prisma.competitor.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, adapterKey: true },
    }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" }, select: { id: true, label: true } }),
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
    prisma.competitorStockout.findMany({
      where: {
        competitor: { active: true },
        categoryId: { not: null },
        pickupDate: { gte: keyToDate(range.fromKey), lte: keyToDate(range.toKey) },
      },
      orderBy: { quotedAt: "desc" },
    }),
  ]);
  return { competitors, categories, ourVehicles, manualCars, stockouts };
}

/** La fuente como estaba en `asOf`: sin lo cotizado después (para comparar contra "hace una semana"). */
export function sourceAsOf(src: ComparisonSource, asOf: Date): ComparisonSource {
  const t = asOf.getTime();
  return {
    ...src,
    manualCars: src.manualCars.map((c) => ({ ...c, prices: c.prices.filter((p) => p.quotedAt.getTime() <= t) })),
    stockouts: src.stockouts.filter((s) => s.quotedAt.getTime() <= t),
  };
}

/**
 * Arma las filas de una vista (Hoy, +30…) tal como se ven en `now`. Pura:
 * la usan la página y el motor de alertas (que también la corre "como estaba
 * hace una semana" con `sourceAsOf`). `extraCells` = precios automáticos
 * (solo con la búsqueda automática prendida); los manuales los pisan.
 */
export function buildComparisonRows(
  src: ComparisonSource,
  opts: {
    offsetDays: number;
    now: Date;
    toleranceDays: number;
    staleDays: number;
    extraCells?: Map<string, Map<string, ComparisonCell>>;
  },
): { rows: ComparisonRow[]; targetKey: string; competitorsWithData: Set<string> } {
  const { offsetDays, now, toleranceDays, staleDays } = opts;
  const targetKey = addDaysToKey(formatDateInput(now), offsetDays);

  // "Nosotros" por categoría: promedio del dailyRate (ya viene de VikRentCar,
  // siempre ARS) de los vehículos propios mapeados a esa categoría.
  const ourByCategory = new Map<string, number[]>();
  for (const v of src.ourVehicles) {
    if (!v.competitorCategoryId || v.dailyRate == null) continue;
    const list = ourByCategory.get(v.competitorCategoryId) ?? [];
    list.push(Number(v.dailyRate));
    ourByCategory.set(v.competitorCategoryId, list);
  }

  const cellsByCategory = new Map<string, Map<string, ComparisonCell>>();
  for (const [categoryId, byCompetitor] of opts.extraCells ?? []) cellsByCategory.set(categoryId, new Map(byCompetitor));

  // Precios manuales: por auto, el que corresponde a esta vista (retiro más
  // cercano a la fecha objetivo, con tolerancia); por competidor y categoría,
  // el auto más barato. Pisan al precio automático de la misma celda. Un
  // "Sin disponibilidad" más reciente que todos esos precios los reemplaza.
  const pickOpts = { targetKey, offsetDays, toleranceDays };
  const manualByCompetitor = new Map<string, ManualCar[]>();
  const competitorsWithData = new Set<string>();
  for (const car of src.manualCars) {
    competitorsWithData.add(car.competitorId);
    const prices: ManualPrice[] = car.prices.map((p) => ({
      id: p.id,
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
      availability: p.availability,
      quotedModel: p.quotedModel,
      location: p.location,
    }));
    const list = manualByCompetitor.get(car.competitorId) ?? [];
    list.push({ label: car.label, categoryId: car.categoryId, current: pickPriceForTarget(prices, pickOpts) });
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
        stale: isStalePrice(p.quotedAt, now, staleDays),
        sourceUrl: p.quoteUrl ?? null,
        pickupDate: p.pickupDate ?? null,
        returnDate: p.returnDate ?? null,
        totalPrice: p.totalPrice ?? null,
        days: p.days ?? null,
        carLabel: car.label,
        createdByName: p.createdByName,
        note: p.note,
        recordId: p.id ?? null,
        availability: p.availability ?? "available",
        quotedModel: p.quotedModel ?? null,
        location: p.location ?? null,
      });
      cellsByCategory.set(categoryId, byCompetitor);
    }
  }

  // "Sin disponibilidad": por competidor × categoría, el de retiro más cercano.
  const stockoutGroups = new Map<string, ComparisonSource["stockouts"]>();
  for (const so of src.stockouts) {
    if (!so.categoryId) continue;
    const key = `${so.competitorId}|${so.categoryId}`;
    stockoutGroups.set(key, [...(stockoutGroups.get(key) ?? []), so]);
  }
  for (const [key, group] of stockoutGroups) {
    const [competitorId, categoryId] = key.split("|");
    const so = pickPriceForTarget(
      group.map((g) => ({ ...g, pickupDate: dateToKey(g.pickupDate), returnDate: dateToKey(g.returnDate) })),
      pickOpts,
    );
    if (!so) continue;
    competitorsWithData.add(competitorId);
    const pricesInView = (manualByCompetitor.get(competitorId) ?? [])
      .filter((c) => c.categoryId === categoryId && c.current != null)
      .map((c) => c.current as ManualPrice);
    if (!stockoutWins(so, pricesInView)) continue;
    const byCompetitor = cellsByCategory.get(categoryId) ?? new Map<string, ComparisonCell>();
    byCompetitor.set(competitorId, {
      source: "manual",
      price: null,
      currency: null,
      status: "unavailable",
      checkedAt: so.quotedAt,
      stale: isStalePrice(so.quotedAt, now, staleDays),
      sourceUrl: so.quoteUrl,
      pickupDate: so.pickupDate,
      returnDate: so.returnDate,
      totalPrice: null,
      days: so.days,
      carLabel: so.carLabel,
      createdByName: so.createdByName,
      note: so.note,
      recordId: so.id,
      availability: "unavailable",
      quotedModel: null,
      location: so.location,
    });
    cellsByCategory.set(categoryId, byCompetitor);
  }

  const rows: ComparisonRow[] = src.categories.map((cat) => {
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
      hasUsd: [...cellsMap.values()].some((c) => c.currency === "usd" && c.price != null),
    };
  });

  return { rows, targetKey, competitorsWithData };
}

export async function getComparisonData(offsetDaysRaw?: number, now = new Date()): Promise<ComparisonData> {
  const settings = await getCompetitorPriceSettings();
  const offsetDays = normalizeOffsetDays(offsetDaysRaw, settings.offsetsDays);
  const targetKey = addDaysToKey(formatDateInput(now), offsetDays);
  const tolerance = settings.dateToleranceDays;

  const [src, currentPrices] = await Promise.all([
    loadComparisonSource({ fromKey: addDaysToKey(targetKey, -tolerance), toKey: addDaysToKey(targetKey, tolerance) }),
    AUTOMATIC_PRICES_ENABLED
      ? prisma.competitorCurrentPrice.findMany({
          where: { pickupOffsetDays: offsetDays },
          include: { priceCheck: true },
        })
      : Promise.resolve([]),
  ]);

  const autoCells = new Map<string, Map<string, ComparisonCell>>();
  for (const cp of currentPrices) {
    const byCompetitor = autoCells.get(cp.categoryId) ?? new Map<string, ComparisonCell>();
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
      recordId: null,
      availability: "available",
      quotedModel: null,
      location: null,
    });
    autoCells.set(cp.categoryId, byCompetitor);
  }

  const { rows, competitorsWithData } = buildComparisonRows(src, {
    offsetDays,
    now,
    toleranceDays: tolerance,
    staleDays: settings.stalePriceDays,
    extraCells: autoCells,
  });

  const hasAutomatic =
    AUTOMATIC_PRICES_ENABLED && src.competitors.some((c) => c.adapterKey !== MANUAL_ADAPTER_KEY);
  // Columnas: con la búsqueda automática apagada, solo los competidores que
  // tienen autos cargados a mano o un "Sin disponibilidad" en esta vista (los
  // demás serían una columna de "—" fija).
  const visibleCompetitors = hasAutomatic
    ? src.competitors
    : src.competitors.filter((c) => competitorsWithData.has(c.id));

  return {
    competitors: visibleCompetitors.map((c) => ({ id: c.id, name: c.name })),
    rows,
    offsetDays,
    offsetsAvailable: settings.offsetsDays,
    targetKey,
    toleranceDays: tolerance,
    staleDays: settings.stalePriceDays,
    hasAutomatic,
  };
}
