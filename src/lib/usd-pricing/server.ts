import "server-only";
import { prisma } from "@/lib/prisma";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { getWebRatesData, type WebRatesData } from "@/lib/web-rates-data";
import { getPricingFx } from "./fx-server";
import {
  CATEGORY_LABELS,
  MONTH_LABELS,
  PRICE_CATEGORIES,
  type ModelUsdPrices,
  type PriceCategory,
  type PricingCalendar,
} from "./core";
import type { FxState } from "./fx";

export type UsdPricingModel = {
  wpCarId: number;
  name: string;
  units: number;
  prices: ModelUsdPrices;
  updatedByName: string | null;
  updatedAt: Date | null;
};

export type UsdPricingData = {
  web: WebRatesData;
  models: UsdPricingModel[];
  years: { year: number; highMonths: number[]; updatedByName: string | null; updatedAt: Date }[];
  specialDays: { key: string; label: string | null }[];
  fx: FxState;
  edits: { id: string; kind: string; summary: string; authorName: string; createdAt: Date }[];
};

const EMPTY_PRICES: ModelUsdPrices = { lowBase: null, lowSpecial: null, highBase: null, highSpecial: null };

/** Vehículos → Tarifas → Precios en USD (v267). */
export async function getUsdPricingData(): Promise<UsdPricingData> {
  const [web, prices, years, specialDays, fx, edits] = await Promise.all([
    getWebRatesData(),
    prisma.pricingModelPrice.findMany(),
    prisma.pricingYear.findMany({ orderBy: { year: "asc" } }),
    prisma.pricingSpecialDay.findMany({ orderBy: { date: "asc" } }),
    getPricingFx(),
    prisma.pricingEdit.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const byCar = new Map(prices.map((p) => [p.wpCarId, p]));
  return {
    web,
    models: web.models.map((m) => {
      const p = byCar.get(m.wpCarId);
      return {
        wpCarId: m.wpCarId,
        name: m.name,
        units: m.units,
        prices: p
          ? { lowBase: p.lowBase, lowSpecial: p.lowSpecial, highBase: p.highBase, highSpecial: p.highSpecial }
          : { ...EMPTY_PRICES },
        updatedByName: p?.updatedByName ?? null,
        updatedAt: p?.updatedAt ?? null,
      };
    }),
    years,
    specialDays: specialDays.map((d) => ({ key: dateToKey(d.date), label: d.label })),
    fx,
    edits,
  };
}

export function toCalendar(data: Pick<UsdPricingData, "years" | "specialDays">): PricingCalendar {
  return {
    highMonthsByYear: new Map(data.years.map((y) => [y.year, y.highMonths])),
    specialDays: new Set(data.specialDays.map((d) => d.key)),
  };
}

function usd(n: number | null): string {
  return n == null ? "—" : `US$ ${n.toLocaleString("es-AR")}`;
}

/** Guarda los cuatro precios de un modelo y deja el cambio en el historial. */
export async function saveModelPrices(wpCarId: number, name: string, next: ModelUsdPrices, authorName: string) {
  const current = await prisma.pricingModelPrice.findUnique({ where: { wpCarId } });
  const before: ModelUsdPrices = current
    ? { lowBase: current.lowBase, lowSpecial: current.lowSpecial, highBase: current.highBase, highSpecial: current.highSpecial }
    : { ...EMPTY_PRICES };
  const changed = PRICE_CATEGORIES.filter((c: PriceCategory) => before[c] !== next[c]);
  if (changed.length === 0) return { changed: 0 };
  const summary = `${name}: ${changed.map((c) => `${CATEGORY_LABELS[c].toLowerCase()} ${usd(before[c])} → ${usd(next[c])}`).join(", ")}`;
  await prisma.$transaction([
    prisma.pricingModelPrice.upsert({
      where: { wpCarId },
      create: { wpCarId, ...next, updatedByName: authorName },
      update: { ...next, updatedByName: authorName },
    }),
    prisma.pricingEdit.create({ data: { kind: "price", summary, authorName } }),
  ]);
  return { changed: changed.length };
}

function monthsText(months: number[]): string {
  return months.length === 0 ? "ninguno" : [...months].sort((a, b) => a - b).map((m) => MONTH_LABELS[m - 1]).join(", ");
}

/** Meses de temporada alta de un año (crea el año si no estaba). */
export async function saveHighMonths(year: number, months: number[], authorName: string) {
  const current = await prisma.pricingYear.findUnique({ where: { year } });
  const sorted = [...new Set(months)].sort((a, b) => a - b);
  if (current && current.highMonths.join(",") === sorted.join(",")) return { changed: false };
  const summary = current
    ? `${year}: temporada alta ${monthsText(current.highMonths)} → ${monthsText(sorted)}`
    : `${year}: calendario nuevo, temporada alta en ${monthsText(sorted)}`;
  await prisma.$transaction([
    prisma.pricingYear.upsert({
      where: { year },
      create: { year, highMonths: sorted, updatedByName: authorName },
      update: { highMonths: sorted, updatedByName: authorName },
    }),
    prisma.pricingEdit.create({ data: { kind: "months", summary, authorName } }),
  ]);
  return { changed: true };
}

function dayMonth(key: string): string {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;
}

/** Marca días como fin de semana largo (los que ya estaban toman el nombre nuevo). */
export async function addSpecialDays(keys: string[], label: string | null, authorName: string) {
  const first = keys[0];
  const last = keys[keys.length - 1];
  const range = first === last ? dayMonth(first) : `${dayMonth(first)} al ${dayMonth(last)}`;
  await prisma.$transaction([
    ...keys.map((key) =>
      prisma.pricingSpecialDay.upsert({
        where: { date: keyToDate(key) },
        create: { date: keyToDate(key), label, createdByName: authorName },
        update: { label },
      }),
    ),
    prisma.pricingEdit.create({
      data: { kind: "special", summary: `Fin de semana largo${label ? ` «${label}»` : ""}: ${range}`, authorName },
    }),
  ]);
}

/** Saca un tramo de días de fin de semana largo. */
export async function removeSpecialDays(from: string, to: string, authorName: string) {
  const res = await prisma.pricingSpecialDay.deleteMany({ where: { date: { gte: keyToDate(from), lte: keyToDate(to) } } });
  if (res.count === 0) return { removed: 0 };
  const range = from === to ? dayMonth(from) : `${dayMonth(from)} al ${dayMonth(to)}`;
  await prisma.pricingEdit.create({
    data: { kind: "special", summary: `Ya no es fin de semana largo: ${range}`, authorName },
  });
  return { removed: res.count };
}

export async function logFxEdit(summary: string, authorName: string) {
  await prisma.pricingEdit.create({ data: { kind: "fx", summary, authorName } });
}
