/**
 * Publicar los precios en USD en VikRentCar (v268): qué se le manda a la web.
 * Puro y testeable; la llamada está en `publish-server.ts`.
 *
 * - Tabla de precios por días (`dispcost`) de cada modelo con los cuatro
 *   precios: el de 1 día es la baja base en pesos y los demás salen de la
 *   regla de alquiler largo (`ruleCost`, igual que v221). Solo las filas que
 *   la web ya tiene.
 * - Temporadas (`seasons`): Andes reemplaza todas. Una por tramo de días
 *   seguidos con la misma categoría (que no sea baja base), en porcentaje
 *   sobre la baja base con 4 decimales (la versión MDZ de VikRentCar guarda
 *   `diffcost` con 4: el precio de 1 día da justo en pesos). Nunca cruzan el
 *   año. Los modelos con el mismo porcentaje en el mismo tramo comparten fila.
 */
import { ruleCost } from "@/lib/web-rate-rule";
import type { LongRentalTier } from "@/lib/long-rental-discount";
import {
  CATEGORY_LABELS,
  PRICE_CATEGORIES,
  addDaysKey,
  categoryForDay,
  usdToArs,
  type ModelUsdPrices,
  type PriceCategory,
  type PricingCalendar,
} from "./core";

const DAY_S = 86_400;

/** Marca de las temporadas que escribe Andes (en `spname`). */
export const ANDES_SEASON_PREFIX = "Andes ·";

/** Si el dólar se mueve más que esto contra el publicado, el sync republica solo (decisión del dueño). */
export const FX_REPUBLISH_THRESHOLD = 0.02;

/** Una fila de `wp_vikrentcar_seasons` como la recibe andes-sync (`PUT /seasons`). */
export type VrcSeasonRow = {
  /** 1 = recargo, 2 = descuento. */
  type: 1 | 2;
  from: number;
  to: number;
  year: number | null;
  diffcost: number;
  /** 2 = porcentaje, 1 = monto fijo. */
  val_pcent: 1 | 2;
  idcars: number[];
  spname: string;
  roundmode: string | null;
  /** El resto de las columnas solo viaja al restaurar la foto (tal cual estaban). */
  extra?: Record<string, string | number | null>;
};

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function utcSeconds(key: string): number {
  return Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / 1000;
}

/**
 * `from`/`to`/`year` de una temporada para que VikRentCar la lea en esas
 * fechas: segundos desde el 1° de enero; un solo día termina a las 23:59:59;
 * `year` = año del inicio (temporada atada al año). En un año bisiesto, si
 * arranca después del 29/02 se resta un día al inicio y al fin (como el
 * wp-admin, `createseason_new`), porque al cobrar VikRentCar los corre un día
 * para adelante.
 *
 * Una temporada que arranca el **1° de marzo de un bisiesto no se puede
 * escribir**: restando el día, VikRentCar la lee desde el 29/02; sin restar,
 * desde el 02/03 (el wp-admin tiene ese error). `buildPublishPlan` nunca la
 * pide (iguala el 29/02 y el 01/03).
 */
export function vrcSeasonWindow(fromKey: string, toKey: string): { from: number; to: number; year: number } {
  if (fromKey.endsWith("-03-01") && isLeap(Number(fromKey.slice(0, 4)))) {
    throw new Error(`VikRentCar no puede empezar una temporada el ${fromKey} (1° de marzo de un año bisiesto).`);
  }
  const fromYear = Number(fromKey.slice(0, 4));
  const toYear = Number(toKey.slice(0, 4));
  const first = utcSeconds(fromKey);
  let second = utcSeconds(toKey);
  if (second === first) second += DAY_S - 1;
  let from = first - utcSeconds(`${fromYear}-01-01`);
  let to = second - utcSeconds(`${toYear}-01-01`);
  if (isLeap(fromYear) && first > utcSeconds(`${fromYear}-02-29`)) {
    from -= DAY_S;
    if (isLeap(toYear) && second > utcSeconds(`${toYear}-02-29`)) {
      to -= !fromKey.endsWith("-12-31") && toKey.endsWith("-12-31") ? 1 : DAY_S;
    }
  }
  return { from, to, year: fromYear };
}

/** % (4 decimales) para pasar de la baja base al precio de la categoría, en pesos. */
export function categoryPercent(lowBaseArs: number, categoryArs: number): number {
  return Math.round((categoryArs / lowBaseArs - 1) * 1_000_000) / 10_000;
}

export type PublishModel = { wpCarId: number; name: string; prices: ModelUsdPrices };

export type PublishInput = {
  models: PublishModel[];
  calendar: PricingCalendar;
  /** Etiqueta de cada fin de semana largo ("YYYY-MM-DD" → nombre). */
  labels: Map<string, string | null>;
  rate: number;
  /** Tabla de la web por modelo (`WpCarRate`): `[días, total]`. */
  webTables: Map<number, [number, number][]>;
  tiers: LongRentalTier[];
  /** Primer día que se cubre (el 1° del mes en curso). */
  fromKey: string;
  /** Último día que se cubre (el 31/12 del último año con calendario). */
  toKey: string;
};

export type PublishCarPlan = { wpCarId: number; name: string; rates: { days: number; cost: number }[] };

export type PublishPlan = {
  cars: PublishCarPlan[];
  seasons: VrcSeasonRow[];
  /** Modelos que no se publican y por qué. */
  skipped: { wpCarId: number; name: string; reason: string }[];
};

function complete(p: ModelUsdPrices): boolean {
  return PRICE_CATEGORIES.every((c) => p[c] != null);
}

function spnameFor(category: PriceCategory, label: string | null): string {
  const base = `${ANDES_SEASON_PREFIX} ${CATEGORY_LABELS[category]}`;
  return (label ? `${base} · ${label}` : base).slice(0, 64);
}

/** Lo que se manda a la web con los precios, el calendario y el dólar dados. */
export function buildPublishPlan(input: PublishInput): PublishPlan {
  const cars: PublishCarPlan[] = [];
  const skipped: PublishPlan["skipped"] = [];
  const rows = new Map<string, VrcSeasonRow>();

  for (const m of input.models) {
    if (!complete(m.prices)) {
      skipped.push({ wpCarId: m.wpCarId, name: m.name, reason: "faltan precios en USD" });
      continue;
    }
    const table = input.webTables.get(m.wpCarId) ?? [];
    if (!table.some(([d]) => d === 1)) {
      skipped.push({ wpCarId: m.wpCarId, name: m.name, reason: "la web no tiene tabla de precios para este modelo" });
      continue;
    }
    const ars = Object.fromEntries(PRICE_CATEGORIES.map((c) => [c, usdToArs(m.prices[c], input.rate)])) as Record<
      PriceCategory,
      number
    >;
    const base = ars.lowBase;
    cars.push({
      wpCarId: m.wpCarId,
      name: m.name,
      rates: table.map(([days]) => ({ days, cost: days === 1 ? base : ruleCost(base, days, input.tiers) })),
    });

    const dayInfo = (key: string) => {
      const category = categoryForDay(key, input.calendar) ?? "lowBase";
      const label = category === "highSpecial" || category === "lowSpecial" ? (input.labels.get(key) ?? null) : null;
      return { category, label };
    };
    // Bisiestos: no puede haber un corte justo el 1° de marzo (ver `vrcSeasonWindow`). Si el 29/02 y
    // el 01/03 son distintos, el más barato de los dos toma la categoría del más caro.
    const overrides = new Map<string, { category: PriceCategory; label: string | null }>();
    for (let y = Number(input.fromKey.slice(0, 4)); y <= Number(input.toKey.slice(0, 4)); y++) {
      const feb29 = `${y}-02-29`;
      const mar1 = `${y}-03-01`;
      if (!isLeap(y) || feb29 < input.fromKey || mar1 > input.toKey) continue;
      const a = dayInfo(feb29);
      const b = dayInfo(mar1);
      if (a.category === b.category && a.label === b.label) continue;
      if (ars[a.category] >= ars[b.category]) overrides.set(mar1, a);
      else overrides.set(feb29, b);
    }

    // Tramos de días seguidos con la misma categoría (y el mismo nombre de fin de semana largo).
    let run: { from: string; to: string; category: PriceCategory; label: string | null } | null = null;
    const flush = () => {
      if (!run || run.category === "lowBase") return;
      const pct = categoryPercent(base, ars[run.category]);
      if (pct === 0) return;
      const w = vrcSeasonWindow(run.from, run.to);
      const type: 1 | 2 = pct > 0 ? 1 : 2;
      const diffcost = Math.abs(pct);
      const spname = spnameFor(run.category, run.label);
      const key = `${w.from}|${w.to}|${w.year}|${type}|${diffcost}|${spname}`;
      const existing = rows.get(key);
      if (existing) existing.idcars.push(m.wpCarId);
      else rows.set(key, { type, ...w, diffcost, val_pcent: 2, idcars: [m.wpCarId], spname, roundmode: "PHP_ROUND_HALF_UP" });
    };
    for (let key = input.fromKey; key <= input.toKey; key = addDaysKey(key, 1)) {
      const { category, label } = overrides.get(key) ?? dayInfo(key);
      const sameYear = run != null && run.from.slice(0, 4) === key.slice(0, 4);
      if (run && sameYear && run.category === category && run.label === label) {
        run.to = key;
        continue;
      }
      flush();
      run = { from: key, to: key, category, label };
    }
    flush();
  }

  const seasons = [...rows.values()].sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || a.from - b.from || a.diffcost - b.diffcost);
  for (const s of seasons) s.idcars.sort((a, b) => a - b);
  return { cars, seasons, skipped };
}

/** Estado de la publicación (`PricingPublish.status`). */
export type PublishStatus = "idle" | "pending" | "ok" | "error" | "restoring" | "restore-error";

/** Lo publicado (para saber si hay cambios sin publicar): precios completos y calendario. */
export type PublishedInputs = {
  prices: Record<string, ModelUsdPrices>;
  years: Record<string, number[]>;
  specialDays: Record<string, string | null>;
};

export function publishedInputs(
  models: PublishModel[],
  years: { year: number; highMonths: number[] }[],
  specialDays: { key: string; label: string | null }[],
): PublishedInputs {
  const prices: Record<string, ModelUsdPrices> = {};
  for (const m of [...models].sort((a, b) => a.wpCarId - b.wpCarId)) {
    if (complete(m.prices)) {
      prices[String(m.wpCarId)] = {
        lowBase: m.prices.lowBase,
        lowSpecial: m.prices.lowSpecial,
        highBase: m.prices.highBase,
        highSpecial: m.prices.highSpecial,
      };
    }
  }
  const y: Record<string, number[]> = {};
  for (const r of [...years].sort((a, b) => a.year - b.year)) y[String(r.year)] = [...r.highMonths].sort((a, b) => a - b);
  const s: Record<string, string | null> = {};
  for (const d of [...specialDays].sort((a, b) => a.key.localeCompare(b.key))) s[d.key] = d.label;
  return { prices, years: y, specialDays: s };
}

/** JSON con las claves ordenadas: Postgres (`jsonb`) no conserva el orden de las claves. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function sameInputs(a: PublishedInputs | null, b: PublishedInputs): boolean {
  return a != null && canonical(a) === canonical(b);
}

/** ¿El dólar se movió lo suficiente para republicar solo? */
export function fxMovedEnough(published: number | null, current: number | null): boolean {
  if (published == null || current == null || published <= 0) return false;
  return Math.abs(current - published) / published > FX_REPUBLISH_THRESHOLD;
}
