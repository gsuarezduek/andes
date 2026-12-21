/**
 * Precio de una reserva manual (v206): el alta precarga lo mismo que cobraría
 * la web y el empleado lo corrige. Mismo cálculo que el presupuestador del
 * Calendario (tarifa del auto por temporada, día + hora extra, descuento por
 * alquiler largo) y los opcionales de VikRentCar (`WpOptional`) como extras.
 *
 * Se guarda en los mismos `booking_*` que una orden de la web, así la entrega
 * lo precarga igual (`handover/page.tsx`): precio por día, días, total,
 * accesorios (desc + importe) y la mejora de seguro como flag.
 *
 * Pura y sin `server-only`: la usan el formulario (cliente) y el alta (servidor).
 */
import { seasonsForDayAndCar, type SeasonRateRow } from "@/lib/season-days";
import { estimateQuoteTotal, quoteBillableDays, quoteDaysBreakdown } from "@/lib/quote-estimate";
import { longRentalTierFor, type LongRentalTier } from "@/lib/long-rental-discount";
import { kmPackKind } from "@/lib/km-pack-web";
import { isInsuranceUpgrade, kmPackTotals, optionalLineAmount } from "@/lib/sync/optionals";
import type { PaymentPriceAdjustment } from "@/lib/quote-price-options";
import type { LocationCatalog } from "@/lib/location-fees";

const DAY_MS = 24 * 60 * 60 * 1000;

export { dayRentFor, isDayRentOptional } from "@/lib/sync/optionals";

/** Opcional de la web tal como se guarda en `WpOptional`. */
export type WebExtra = { wpId: number; name: string; cost: number | null; perDay: boolean; hasMany: boolean };

/** Catálogos de la web para cotizar en el alta (`getRentalPriceCatalog`). */
export type RentalPriceCatalog = {
  seasonRows: SeasonRateRow[];
  extraHourPercent: number | null;
  longRentalTiers: LongRentalTier[];
  adjustments: PaymentPriceAdjustment[];
  location: LocationCatalog;
  extras: WebExtra[];
  /** Descuentos opcionales de los medios de pago de Andes (v145, ej. Efectivo −10 %). */
  cashDiscounts: OptionalDiscount[];
  /** ISO de "ahora" en el servidor: la tarifa del auto es la de hoy. */
  now: string;
};

/** Lo que eligió el empleado: id del opcional y cantidad (1 si no admite varios). */
export type ExtraChoice = { wpId: number; qty: number };

/** Máximo de unidades de un opcional que admite varios (los packs de km llegan a 20). */
export const EXTRA_MAX_QTY = 20;

/**
 * Opcionales que se ofrecen para un auto: todos los de la web salvo el pack de
 * km del otro tipo (un auto no lleva el de camionetas, y al revés). Sin auto
 * elegido, se muestran todos.
 */
export function extrasForVehicle(catalog: WebExtra[], isTruck: boolean | null): WebExtra[] {
  return catalog.filter((o) => {
    if (isTruck == null) return true;
    const kind = kmPackKind(o.name);
    return kind == null || kind === (isTruck ? "truck" : "car");
  });
}

/**
 * Importe de un opcional: costo × días (si es por día) × cantidad. El permiso
 * de cruce a Chile vale un día de alquiler: `dayRent` (`dayRentFor`).
 */
export function extraLineAmount(extra: WebExtra, qty: number, days: number, dayRent: number | null = null): number {
  return optionalLineAmount(extra, qty, days, dayRent);
}

export type ResolvedExtras = {
  /** Lo que se guarda en `bookingAccessories` (todo menos la mejora de seguro y los packs de km), o null. */
  accessoriesDesc: string | null;
  /** Importe de esos accesorios, o null si no hay. */
  accessoriesAmount: number | null;
  insuranceUpgrade: boolean;
  /** Packs de km (v209): van aparte para que la entrega los pase al contrato. */
  kmPacks: number | null;
  kmPackPrice: number | null;
  /** Todos los extras elegidos, seguro incluido (lo que suma al total). */
  total: number;
};

/**
 * Extras elegidos → datos de la reserva, igual que una orden de la web
 * (`resolveOptionals`): la mejora de seguro es un flag, los packs de km van
 * aparte (cantidad y precio por pack) y el resto como accesorios con su importe. Los ids que no están en el catálogo se ignoran.
 * `dayRent` = un día de alquiler, para el permiso de Chile (`dayRentFor`).
 */
export function resolveExtras(
  choices: ExtraChoice[],
  catalog: WebExtra[],
  days: number,
  dayRent: number | null = null,
): ResolvedExtras {
  const byId = new Map(catalog.map((o) => [o.wpId, o]));
  const desc: string[] = [];
  let accessories = 0;
  let anyAccessory = false;
  let insuranceUpgrade = false;
  let packs = 0;
  let packsAmount = 0;
  let total = 0;
  const seen = new Set<number>();
  for (const c of choices) {
    const extra = byId.get(c.wpId);
    if (!extra || seen.has(c.wpId)) continue;
    const qty = extra.hasMany ? Math.min(EXTRA_MAX_QTY, Math.max(0, Math.floor(c.qty))) : c.qty > 0 ? 1 : 0;
    if (qty === 0) continue;
    seen.add(c.wpId);
    const amount = extraLineAmount(extra, qty, days, dayRent);
    total += amount;
    if (isInsuranceUpgrade(extra.name)) {
      insuranceUpgrade = true;
      continue;
    }
    if (kmPackKind(extra.name)) {
      packs += qty;
      packsAmount += amount;
      continue;
    }
    anyAccessory = true;
    desc.push(qty > 1 ? `${extra.name} ×${qty}` : extra.name);
    accessories += amount;
  }
  return {
    accessoriesDesc: desc.length > 0 ? desc.join(", ") : null,
    accessoriesAmount: anyAccessory ? accessories : null,
    insuranceUpgrade,
    ...kmPackTotals(packs, packsAmount),
    total,
  };
}

/** Lee el JSON de extras del formulario (`[{ wpId, qty }]`); lo inválido se descarta. */
export function parseExtraChoices(raw: unknown): ExtraChoice[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data.flatMap((d) => {
    const wpId = Number((d as Record<string, unknown> | null)?.wpId);
    const qty = Number((d as Record<string, unknown> | null)?.qty);
    return Number.isInteger(wpId) && wpId > 0 && Number.isFinite(qty) && qty > 0 ? [{ wpId, qty }] : [];
  });
}

export type RentEstimate = {
  /** Días que se cobran (el resto de horas extra redondea a un día más). */
  days: number;
  /** Alquiler a precio de lista (tarifa por temporada + horas extra). */
  listRent: number;
  /** Alquiler con el descuento por alquiler largo, si corresponde. */
  rent: number;
  longRental: LongRentalTier | null;
  /** Hay días con un aumento de temporada en el rango. */
  hasSeason: boolean;
};

/**
 * Alquiler sugerido para un auto y un rango, como el presupuestador del
 * Calendario: la tarifa de hoy des-aplica la temporada de hoy y se vuelve a
 * aplicar la de cada día. null si el auto no tiene tarifa de la web.
 */
export function estimateRent(input: {
  dailyRate: number | null;
  wpCarId: number | null;
  seasonRows: SeasonRateRow[];
  startAt: Date;
  endAt: Date;
  now: Date;
  extraHourPercent: number | null;
  longRentalTiers: LongRentalTier[];
}): RentEstimate | null {
  if (input.dailyRate == null || input.endAt <= input.startAt) return null;
  const breakdown = quoteDaysBreakdown(input.startAt, input.endAt, input.extraHourPercent);
  const calendarDays = breakdown.days + (breakdown.extraHours > 0 ? 1 : 0);
  const daySeasons = Array.from({ length: calendarDays }, (_, i) =>
    seasonsForDayAndCar(input.seasonRows, new Date(input.startAt.getTime() + i * DAY_MS), input.wpCarId),
  );
  const todaySeasons = seasonsForDayAndCar(input.seasonRows, input.now, input.wpCarId);
  const estimate = estimateQuoteTotal(input.dailyRate, todaySeasons, daySeasons, breakdown, input.extraHourPercent);
  if (!estimate) return null;
  // Mismo criterio que `quotePriceOptions`: el tramo se mide con los días completos.
  const longRental = longRentalTierFor(breakdown.days, input.longRentalTiers);
  const rent = longRental ? Math.round(estimate.total * (1 - longRental.percent / 100)) : estimate.total;
  return {
    days: quoteBillableDays(input.startAt, input.endAt, input.extraHourPercent),
    listRent: estimate.total,
    rent,
    longRental,
    hasSeason: daySeasons.some((s) => s.length > 0),
  };
}

export type PaymentPriceLine = { methods: string[]; label: string; total: number };

/**
 * Cuánto queda el total con cada descuento por medio de pago de la web (hoy
 * −5 % con transferencia o cripto). Igual que la web, el % va sobre todo el
 * total (traslado y extras incluidos), ya con el descuento por alquiler largo
 * (10 % y 5 % = 14,5 %; v222, antes se sumaban, v156).
 */
export function paymentDiscountLines(input: { total: number; adjustments: PaymentPriceAdjustment[] }): PaymentPriceLine[] {
  const groups = new Map<number, string[]>();
  for (const a of input.adjustments) {
    if (a.unit !== "percent" || !Number.isFinite(a.value) || a.value >= 0) continue;
    const methods = groups.get(a.value) ?? [];
    if (!methods.includes(a.name)) methods.push(a.name);
    groups.set(a.value, methods);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([value, methods]) => ({
      methods,
      label: `−${Math.abs(value).toLocaleString("es-AR")} %`,
      total: Math.max(0, Math.round(input.total * (1 + value / 100))),
    }));
}

/** Medio de pago de Andes con descuento opcional (`PaymentMethod.optionalDiscountPercent`, v145). */
export type OptionalDiscount = { name: string; percent: number };

/**
 * Cuánto queda el total pagando todo con un medio de Andes que tiene
 * descuento opcional (hoy Efectivo −10 %). Es solo una referencia: el total
 * de la reserva queda sin descuento y el % se aplica al cargar el pago, como
 * en «Agregar pago» (v145).
 */
export function optionalDiscountLines(total: number, discounts: OptionalDiscount[]): PaymentPriceLine[] {
  return discounts
    .filter((d) => Number.isFinite(d.percent) && d.percent > 0 && d.percent < 100)
    .map((d) => ({
      methods: [d.name],
      label: `−${d.percent.toLocaleString("es-AR")} %`,
      total: Math.max(0, Math.round(total * (1 - d.percent / 100))),
    }));
}
