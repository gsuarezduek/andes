import "server-only";
import { prisma } from "@/lib/prisma";
import { formatArs, deductibleConditions, deductiblesFor } from "@/lib/contract";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { dateToKey } from "@/lib/rooms/dates";
import { addDaysToKey } from "@/lib/rooms/ical";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import type { SeasonRateRow } from "@/lib/calendar";
import { getLocationCatalog } from "@/lib/location-catalog";
import { defaultPlaceId, findLocationFee, locationFeeAmount, type LocationCatalog } from "@/lib/location-fees";
import { estimateBotQuote, isPriceConfirmedForDate, MAX_PRICE_HORIZON_DAYS } from "@/lib/whatsapp/bot/availability";
import { OPEN_INQUIRY } from "@/lib/whatsapp/inquiries";
import { modelSlug, type TemplateContext, type TemplateVariable } from "@/lib/whatsapp/template-vars";
import { joinMethods } from "@/lib/quote-price-options";
import { transferDiscount, webPaymentDiscounts } from "@/lib/payment-discounts";
import { getCashDiscount } from "@/lib/payment-discounts-server";
import { formatLongRentalTiers, parseLongRentalTiers, DEFAULT_LONG_RENTAL_TIERS, type LongRentalTier } from "@/lib/long-rental-discount";

/**
 * Valores de las variables de las plantillas rápidas. Fuente única:
 * - `precio:<modelo>`: tarifa de lista de 1 día (`Vehicle.dailyRate` con las
 *   temporadas de VikRentCar), el mismo cálculo que el bot (`estimateBotQuote`).
 *   Del día de la consulta del chat si tiene fecha; si no, de hoy. Más allá de
 *   `MAX_PRICE_HORIZON_DAYS` no hay precio confirmado: queda sin valor
 *   (decisión del dueño: no usar la tarifa de hoy para una fecha lejana).
 * - Franquicias, km, pack de km y hora extra: Configuración → Condiciones.
 * - Recargo con tarjeta y entrega en hotel o aeropuerto: lo que cobra la web (VikRentCar).
 * - Descuentos (v156): transferencia/cripto de la web, efectivo de Medios de
 *   pago y alquiler largo de Condiciones — los mismos números que usa el bot.
 */

const pct = (n: number) => `${n.toLocaleString("es-AR")}%`;

/**
 * Lugar de la web cuyo nombre tiene `keyword` ("Hotel en Ciudad de Mendoza
 * Auto/Camioneta", "Aeropuerto Mendoza Auto/Camioneta") ↔ oficina, un tramo,
 * como lo cobra la web.
 */
function placeDeliveryFees(catalog: LocationCatalog, keyword: string): { car: number | null; truck: number | null } {
  const office = defaultPlaceId(catalog.places);
  const fee = (truck: boolean) => {
    const place = catalog.places.find((p) => {
      const name = p.name.toLowerCase();
      return name.includes(keyword) && name.includes("camioneta") === truck;
    });
    if (office == null || !place || place.id === office) return null;
    const found = findLocationFee(catalog.fees, office, place.id);
    return found ? locationFeeAmount(found, 1) : null;
  };
  return { car: fee(false), truck: fee(true) };
}

export const hotelDeliveryFees = (catalog: LocationCatalog) => placeDeliveryFees(catalog, "hotel");
export const airportDeliveryFees = (catalog: LocationCatalog) => placeDeliveryFees(catalog, "aeropuerto");

type WpMethod = { name: string; active: boolean | null; priceAdjustmentValue: number | null; priceAdjustmentUnit: "percent" | "fixed" | null };

const CARD = /tarjeta|stripe|cr[eé]dito|d[eé]bito|card/i;

/** Recargo de la web al pagar con tarjeta. "0%" si el medio existe sin recargo; null si no hay medio con tarjeta. */
export function cardSurcharge(methods: WpMethod[]): { text: string; amount: number; kind: "percent" | "money" } | null {
  const cards = methods.filter((m) => m.active !== false && CARD.test(m.name));
  if (cards.length === 0) return null;
  const charged = cards
    .filter((m) => m.priceAdjustmentValue != null && m.priceAdjustmentValue > 0 && m.priceAdjustmentUnit)
    .sort((a, b) => b.priceAdjustmentValue! - a.priceAdjustmentValue!)[0];
  if (!charged) return { text: pct(0), amount: 0, kind: "percent" };
  const value = charged.priceAdjustmentValue!;
  return charged.priceAdjustmentUnit === "percent"
    ? { text: pct(value), amount: value, kind: "percent" }
    : { text: formatArs(value), amount: value, kind: "money" };
}

export type TemplateValueInputs = {
  conditions: {
    kmPerDay: number | null;
    extraKmRate: number | null;
    extraHourPercent: number | null;
    kmPackPrice: number | null;
    kmPackPriceTruck: number | null;
    deductibles: Parameters<typeof deductiblesFor>[1];
  } | null;
  vehicles: { brand: string; model: string; dailyRate: number | null; wpCarId: number | null }[];
  seasonRows: SeasonRateRow[];
  catalog: LocationCatalog;
  wpMethods: WpMethod[];
  /** Descuento opcional por pagar el saldo en efectivo (Medios de pago, v145). */
  cashDiscount?: { name: string; percent: number } | null;
  /** Tramos de alquiler largo (Configuración → Condiciones). */
  longRentalTiers?: LongRentalTier[];
  /** "YYYY-MM-DD" del día a cotizar. */
  priceDate: string;
  now: Date;
};

/** Pura (salvo el formato): arma todas las variables con su valor. */
export function buildTemplateVariables(input: TemplateValueInputs): TemplateVariable[] {
  const vars: TemplateVariable[] = [];
  const c = input.conditions;
  const missing = "sin cargar en Configuración → Condiciones";

  const money = (key: string, group: string, label: string, amount: number | null, hints: string[], reason = missing) =>
    vars.push({ key, group, label, value: amount != null ? formatArs(amount) : null, amount, kind: "money", hints, ...(amount == null ? { missingReason: reason } : {}) });

  /** Variable sin sufijo ("$X" o "$X en autos y $Y en camionetas") más la de autos y la de camionetas. */
  const carTruck = (key: string, group: string, label: string, car: number | null, truck: number | null, hints: string[], reason = missing) => {
    const truckOrCar = truck ?? car;
    const same = car != null && truckOrCar === car;
    vars.push({
      key,
      group,
      label: `${label} (autos y camionetas)`,
      value: car == null ? null : same ? formatArs(car) : `${formatArs(car)} en autos y ${formatArs(truckOrCar)} en camionetas`,
      amount: same ? car : null,
      kind: "money",
      hints,
      ...(car == null ? { missingReason: reason } : {}),
    });
    money(`${key}:auto`, group, `${label} (autos)`, car, [...hints, "auto"], reason);
    money(`${key}:camioneta`, group, `${label} (camionetas)`, truckOrCar, [...hints, "camioneta"], reason);
  };

  // Precios de lista por día, uno por modelo activo.
  const confirmed = isPriceConfirmedForDate(mendozaWallTimeToUtc(`${input.priceDate}T00:00`), input.now);
  const models = new Map<string, { label: string; dailyRate: number | null; wpCarId: number | null }>();
  for (const v of [...input.vehicles].sort((a, b) => (a.wpCarId ?? Infinity) - (b.wpCarId ?? Infinity))) {
    const slug = modelSlug(v.model) || modelSlug(`${v.brand} ${v.model}`);
    if (!slug) continue;
    const prev = models.get(slug);
    if (!prev) models.set(slug, { label: vehicleBrandModel(v), dailyRate: v.dailyRate, wpCarId: v.wpCarId });
    else if (prev.dailyRate == null && v.dailyRate != null) models.set(slug, { ...prev, dailyRate: v.dailyRate, wpCarId: v.wpCarId });
  }
  for (const [slug, m] of [...models].sort((a, b) => a[1].label.localeCompare(b[1].label))) {
    const quote =
      confirmed && m.dailyRate != null
        ? estimateBotQuote({
            dailyRate: m.dailyRate,
            wpCarId: m.wpCarId,
            seasonRows: input.seasonRows,
            startDate: input.priceDate,
            endDate: addDaysToKey(input.priceDate, 1),
            now: input.now,
          })
        : null;
    const reason = !confirmed
      ? `sin precio confirmado para esa fecha (más de ${MAX_PRICE_HORIZON_DAYS} días)`
      : "el modelo no tiene tarifa cargada";
    money(`precio:${slug}`, "Precio de lista por día", m.label, quote?.listTotal ?? null, slug.split("_"), reason);
  }

  const d = c?.deductibles;
  const truckDeductibles = d ? deductiblesFor(true, d) : null;
  carTruck("franquicia", "Seguro", "Franquicia", d?.deductible ?? null, truckDeductibles?.deductible ?? null, ["franquicia", "seguro"]);
  carTruck(
    "franquicia_reducida",
    "Seguro",
    "Franquicia con mejora de seguro",
    d?.deductibleReduced ?? null,
    truckDeductibles?.deductibleReduced ?? null,
    ["reducida", "mejora"],
  );

  vars.push({
    key: "km_incluidos",
    group: "Kilómetros",
    label: "Km incluidos por día",
    value: c?.kmPerDay != null ? String(c.kmPerDay) : null,
    amount: c?.kmPerDay ?? null,
    kind: "number",
    hints: ["km", "dia"],
    ...(c?.kmPerDay == null ? { missingReason: missing } : {}),
  });
  money("km_extra", "Kilómetros", "Precio por km extra", c?.extraKmRate ?? null, ["extra", "km"]);
  carTruck("pack_km", "Kilómetros", "Pack de km adicional", c?.kmPackPrice ?? null, c?.kmPackPriceTruck ?? null, ["pack"]);

  vars.push({
    key: "hora_extra",
    group: "Pagos y extras",
    label: "Hora extra (% de la tarifa diaria)",
    value: c?.extraHourPercent != null ? pct(c.extraHourPercent) : null,
    amount: c?.extraHourPercent ?? null,
    kind: "percent",
    hints: ["hora"],
    ...(c?.extraHourPercent == null ? { missingReason: missing } : {}),
  });
  const card = cardSurcharge(input.wpMethods);
  vars.push({
    key: "recargo_tarjeta",
    group: "Pagos y extras",
    label: "Recargo con tarjeta (web)",
    value: card?.text ?? null,
    amount: card?.amount ?? null,
    kind: card?.kind ?? "percent",
    hints: ["tarjeta", "recargo"],
    ...(card ? {} : { missingReason: "la web no tiene un medio de pago con tarjeta" }),
  });
  const transfer = transferDiscount(
    webPaymentDiscounts(
      input.wpMethods
        .filter((m) => m.active !== false && m.priceAdjustmentValue != null && m.priceAdjustmentUnit)
        .map((m) => ({ name: m.name, value: m.priceAdjustmentValue!, unit: m.priceAdjustmentUnit! })),
    ),
  );
  vars.push({
    key: "descuento_transferencia",
    group: "Pagos y extras",
    label: transfer ? `Descuento con ${joinMethods(transfer.methods)} (web)` : "Descuento por transferencia (web)",
    value: transfer ? pct(transfer.percent) : null,
    amount: transfer?.percent ?? null,
    kind: "percent",
    hints: ["transferencia", "cripto", "descuento"],
    ...(transfer ? {} : { missingReason: "la web no tiene descuento por transferencia" }),
  });
  const cash = input.cashDiscount ?? null;
  vars.push({
    key: "descuento_efectivo",
    group: "Pagos y extras",
    label: "Descuento pagando el saldo en efectivo",
    value: cash ? pct(cash.percent) : null,
    amount: cash?.percent ?? null,
    kind: "percent",
    hints: ["efectivo", "descuento"],
    ...(cash ? {} : { missingReason: "sin cargar en Configuración → Medios de pago" }),
  });
  const longTiers = formatLongRentalTiers(input.longRentalTiers ?? []);
  vars.push({
    key: "descuento_alquiler_largo",
    group: "Pagos y extras",
    label: "Descuento por alquiler largo (tramos)",
    value: longTiers,
    // Sin número: es una lista de tramos, no un monto para «Revisar montos fijos».
    amount: null,
    kind: "percent",
    hints: ["largo", "semana", "descuento"],
    ...(longTiers ? {} : { missingReason: missing }),
  });
  const hotel = hotelDeliveryFees(input.catalog);
  carTruck("entrega_hotel", "Pagos y extras", "Entrega en hotel, por tramo", hotel.car, hotel.truck, ["hotel"], "la web no tiene el costo del hotel");
  const airport = airportDeliveryFees(input.catalog);
  carTruck(
    "entrega_aeropuerto",
    "Pagos y extras",
    "Entrega en el aeropuerto, por tramo",
    airport.car,
    airport.truck,
    ["aeropuerto"],
    "la web no tiene el costo del aeropuerto",
  );

  return vars;
}

/** Datos crudos que comparten las plantillas y el bot. */
export async function loadTemplateInputs() {
  const [settings, vehicles, seasons, catalog, wpMethods, cashDiscount] = await Promise.all([
    prisma.conditionSettings.findUnique({ where: { id: 1 } }),
    prisma.vehicle.findMany({
      where: { archivedAt: null },
      select: { brand: true, model: true, dailyRate: true, wpCarId: true },
    }),
    prisma.seasonRate.findMany({ select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true } }),
    getLocationCatalog(),
    prisma.wpPaymentMethod.findMany({
      select: { name: true, active: true, priceAdjustmentValue: true, priceAdjustmentUnit: true },
      orderBy: [{ wpGatewayId: "asc" }, { name: "asc" }],
    }),
    getCashDiscount(),
  ]);
  const n = (v: { toString(): string } | null) => (v != null ? Number(v) : null);
  return {
    conditions: settings
      ? {
          kmPerDay: settings.kmPerDay,
          extraKmRate: n(settings.extraKmRate),
          extraHourPercent: settings.extraHourPercent,
          kmPackPrice: n(settings.kmPackPrice),
          kmPackPriceTruck: n(settings.kmPackPriceTruck),
          deductibles: deductibleConditions(settings),
        }
      : null,
    vehicles: vehicles.map((v) => ({ ...v, dailyRate: n(v.dailyRate) })),
    seasonRows: seasons.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) })),
    catalog,
    wpMethods: wpMethods.map((m) => ({ ...m, priceAdjustmentValue: n(m.priceAdjustmentValue) })),
    cashDiscount,
    longRentalTiers: settings ? parseLongRentalTiers(settings.longRentalTiers) : DEFAULT_LONG_RENTAL_TIERS,
  };
}

/**
 * Contexto para un chat: las tarifas son las del día de retiro de la consulta
 * abierta (si es futuro); si no, las de hoy. Sin chat (revisión de montos), hoy.
 */
export async function getTemplateContext(conversationId?: string, now = new Date()): Promise<TemplateContext> {
  const today = formatDateInput(now);
  const [inputs, inquiry] = await Promise.all([
    loadTemplateInputs(),
    conversationId
      ? prisma.whatsAppInquiry.findFirst({
          where: { conversationId, ...OPEN_INQUIRY, startDate: { not: null } },
          orderBy: { openedAt: "desc" },
          select: { startDate: true },
        })
      : null,
  ]);
  const inquiryDate = inquiry?.startDate ? dateToKey(inquiry.startDate) : null;
  const priceDate = inquiryDate && inquiryDate > today ? inquiryDate : today;
  return {
    variables: buildTemplateVariables({ ...inputs, priceDate, now }),
    priceDate,
    priceDateFromInquiry: priceDate !== today,
  };
}
