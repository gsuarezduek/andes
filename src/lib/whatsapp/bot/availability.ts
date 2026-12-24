/**
 * Disponibilidad de autos para el bot de WhatsApp: rango de fechas + auto
 * puntual opcional. Lógica de fechas/solapamiento separada de la query a DB
 * (`checkAvailability`) para poder testearla sin Prisma — mismo patrón que
 * `computeRentalPayments`/`serviceOverdueSeverity`.
 */
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { transmissionLabel, vehicleTransmission, vehicleTypeLabel } from "@/lib/vehicle-specs";
import { seasonsForDayAndCar, type SeasonRateRow } from "@/lib/calendar";
import { buildQuoteRange, estimateQuoteTotal, quoteDaysBreakdown, quotePricePerDay } from "@/lib/quote-estimate";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
import { priceOptionLabel, quotePriceOptions, type PaymentPriceAdjustment } from "@/lib/quote-price-options";
import { formatLongRentalTiers, type LongRentalTier } from "@/lib/long-rental-discount";
import { getLongRentalTiers } from "@/lib/long-rental-settings";
import { botPaymentDiscounts, webPaymentDiscounts, type BotPaymentDiscount } from "@/lib/payment-discounts";
import { getCashDiscount } from "@/lib/payment-discounts-server";
import { activeHoldWhere } from "@/lib/booking-links/web";
import { activeBlockWhere } from "@/lib/vehicle-blocks/core";
import type { PickupSlotStatus } from "@/lib/pickup-slots";
import { getPickupSlotStatus } from "@/lib/pickup-slots-server";

/** Como máximo, cuántos días de rango puede pedir una consulta. */
export const MAX_AVAILABILITY_RANGE_DAYS = 60;
/** Como máximo, cuánto hacia adelante puede empezar el rango consultado. */
export const MAX_AVAILABILITY_HORIZON_DAYS = 180;
/**
 * Ventana en la que la cotización del bot (tarifa base × temporadas de cada
 * día, ver `estimateBotQuote`) se considera un precio confirmado. Más allá,
 * puede haber una temporada/aumento todavía sin cargar en VikRentCar — no hay
 * que cotizar ese número como si fuera el precio real.
 */
export const MAX_PRICE_HORIZON_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export type AvailabilityRange = { startUtc: Date; endUtc: Date };
export type AvailabilityRangeResult = { ok: true; range: AvailabilityRange } | { ok: false; error: string };

/**
 * Valida y convierte un rango "YYYY-MM-DD".."YYYY-MM-DD" (hora de pared
 * Mendoza) a instantes UTC. `now` se recibe explícito para poder testear sin
 * depender del reloj real.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseAvailabilityRange(startDate: string, endDate: string, now: Date): AvailabilityRangeResult {
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate)) {
    return { ok: false, error: "Fechas inválidas. Usá el formato YYYY-MM-DD." };
  }
  const startUtc = mendozaWallTimeToUtc(`${startDate}T00:00`);
  const endUtc = mendozaWallTimeToUtc(`${endDate}T23:59`);
  if (Number.isNaN(startUtc.getTime()) || Number.isNaN(endUtc.getTime())) {
    return { ok: false, error: "Fechas inválidas. Usá el formato YYYY-MM-DD." };
  }
  if (endUtc <= startUtc) {
    return { ok: false, error: "La fecha de devolución tiene que ser posterior a la de retiro." };
  }
  const todayStart = mendozaWallTimeToUtc(`${formatDateInput(now)}T00:00`);
  if (startUtc < todayStart) {
    return { ok: false, error: "La fecha de retiro no puede ser en el pasado." };
  }
  const horizonEnd = new Date(todayStart.getTime() + MAX_AVAILABILITY_HORIZON_DAYS * DAY_MS);
  if (startUtc > horizonEnd) {
    return { ok: false, error: `Como máximo puedo consultar hasta ${MAX_AVAILABILITY_HORIZON_DAYS} días hacia adelante.` };
  }
  const rangeDays = Math.round((endUtc.getTime() - startUtc.getTime()) / DAY_MS);
  if (rangeDays > MAX_AVAILABILITY_RANGE_DAYS) {
    return { ok: false, error: `Como máximo puedo consultar un rango de ${MAX_AVAILABILITY_RANGE_DAYS} días.` };
  }
  return { ok: true, range: { startUtc, endUtc } };
}

/**
 * ¿La fecha de retiro cae dentro de la ventana de precio confirmado? Pura y
 * testeada aparte, mismo criterio que `parseAvailabilityRange` (recibe `now`
 * explícito en vez de leer el reloj real).
 */
export function isPriceConfirmedForDate(startUtc: Date, now: Date): boolean {
  const todayStart = mendozaWallTimeToUtc(`${formatDateInput(now)}T00:00`);
  const priceHorizonEnd = new Date(todayStart.getTime() + MAX_PRICE_HORIZON_DAYS * DAY_MS);
  return startUtc <= priceHorizonEnd;
}

export type AvailabilityVehicle = {
  id: string;
  brand: string;
  model: string;
  name: string | null;
  dailyRate: number | null;
  /** Modelo de VikRentCar — para saber qué temporadas le aplican. */
  wpCarId?: number | null;
};

/** Mismo horario por defecto que el presupuestador del Calendario
 *  (`DEFAULT_TIME` en quote-form-modal.tsx): retiro y devolución a la misma
 *  hora → se cobran las noches entre las dos fechas (mínimo 1 día). */
const BOT_QUOTE_TIME = "09:00";

/**
 * Supuestos de toda cotización del bot, explícitos en la respuesta de la
 * herramienta para que cotice solo con las fechas, sin pedir antes hora ni
 * lugar (v156).
 */
export const BOT_QUOTE_ASSUMPTIONS = `Precio de referencia con retiro y devolución a las ${BOT_QUOTE_TIME} en la oficina, sin traslado. Con otro horario puede sumarse una hora extra; entregar o devolver en el aeropuerto o un hotel suma el traslado. Cotizá igual con estos supuestos y aclaralo.`;

/** Supuestos de una cotización con los horarios del cliente (v264): ya trae las horas extra. */
export function botQuoteAssumptionsWithTimes(pickupTime: string, returnTime: string): string {
  return `Precio con retiro a las ${pickupTime} y devolución a las ${returnTime} en la oficina, sin traslado; las horas extra (o el día extra, si llegan al tope) ya están incluidas. Entregar o devolver en el aeropuerto o un hotel suma el traslado.`;
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Rango de disponibilidad con los horarios del cliente (v264): el auto tiene
 * que estar libre desde la hora de retiro hasta la de devolución, no los días
 * enteros. Sin horarios, el rango de días completos de `parseAvailabilityRange`.
 */
export function availabilityRangeWithTimes(
  startDate: string,
  endDate: string,
  pickupTime: string | undefined,
  returnTime: string | undefined,
  dayRange: AvailabilityRange,
): AvailabilityRangeResult {
  if (!pickupTime && !returnTime) return { ok: true, range: dayRange };
  if (!pickupTime || !returnTime) return { ok: false, error: "Mandá las dos horas (retiro y devolución) o ninguna." };
  if (!HH_MM.test(pickupTime) || !HH_MM.test(returnTime)) return { ok: false, error: "Horario inválido. Usá el formato HH:MM (24 h)." };
  const startUtc = mendozaWallTimeToUtc(`${startDate}T${pickupTime}`);
  const endUtc = mendozaWallTimeToUtc(`${endDate}T${returnTime}`);
  if (endUtc <= startUtc) return { ok: false, error: "La devolución tiene que ser posterior al retiro." };
  return { ok: true, range: { startUtc, endUtc } };
}

export type BotQuotePrice = {
  /** A quién aplica: "con Transferencia Argentina o Cripto (−5 %)", "con otros medios de pago", "con cualquier medio de pago". */
  paymentMethods: string;
  total: number;
  pricePerDay: number | null;
  /** % de descuento del medio de pago, explícito (5 = −5 %); null sin descuento del medio. */
  paymentDiscountPercent: number | null;
};

export type BotQuote = {
  /** Total del rango a precio de lista (sin ningún descuento), con la temporada de cada día aplicada y las horas extra incluidas. */
  listTotal: number;
  /** Días completos que se cobran (`billable_days`): con un resto que llega al tope de hora extra, ya incluye ese día. */
  days: number;
  /** Horas extra cobradas aparte (1 hasta el tope − 1), 0 si no hay. */
  extraHours: number;
  /** Importe de lista de esas horas extra (ya dentro de `listTotal`), 0 si no hay. */
  extraHoursCost: number;
  /** Km incluidos: días completos × km por día de Condiciones; null sin km por día cargado. */
  includedKm: number | null;
  /** Promedio por día de lista (listTotal ÷ días). */
  listPricePerDay: number | null;
  /** Descuento por alquiler largo ya aplicado en `prices`, o null si no corresponde. */
  longRentalDiscount: LongRentalTier | null;
  /**
   * Lo que se cotiza, siempre al menos un precio: con los descuentos/recargos
   * por medio de pago de VikRentCar (primero los descuentos) y el resto de los
   * medios; con alquiler largo ya descontado. Ver `quotePriceOptions`.
   */
  prices: BotQuotePrice[];
};

/**
 * Cotización del bot para un auto y un rango "YYYY-MM-DD" — **el mismo
 * cálculo que el presupuestador del Calendario** (`estimateQuoteTotal`):
 * reconstruye la tarifa base a partir de `dailyRate` (que ya trae la
 * temporada de HOY) y vuelve a aplicar, día por día, las temporadas vigentes
 * ese día para ese modelo. Pura (recibe `now` y las temporadas explícitas).
 * `null` si el auto no tiene tarifa.
 */
export function estimateBotQuote(input: {
  dailyRate: number | null;
  wpCarId: number | null;
  seasonRows: SeasonRateRow[];
  startDate: string;
  endDate: string;
  now: Date;
  priceAdjustments?: PaymentPriceAdjustment[];
  longRentalTiers?: LongRentalTier[];
  /**
   * Link de reserva (v172): rango exacto con horario y días como los cuenta la
   * web (sin hora extra aparte), en vez de las 09:00 por defecto.
   */
  exact?: { startAt: Date; endAt: Date; days: number };
  /**
   * Horarios del cliente (HH:MM, v264): con los dos, las horas de más sobre
   * los días completos se cobran como hora extra (o como un día más desde el
   * tope), igual que el presupuestador del Calendario. Sin ellos, 09:00 y 09:00.
   */
  pickupTime?: string;
  returnTime?: string;
  /** % de la tarifa diaria por hora extra (Configuración → Condiciones). Sin él, el resto se cobra como día completo. */
  extraHourPercent?: number | null;
  /** Km incluidos por día (Configuración → Condiciones), para `includedKm`. */
  kmPerDay?: number | null;
  /** Traslado, que entra en los precios por medio de pago (como el presupuestador). */
  deliveryFee?: number;
}): BotQuote | null {
  const times = input.pickupTime && input.returnTime;
  const { startAt, endAt } =
    input.exact ??
    buildQuoteRange(
      input.startDate,
      input.endDate,
      times ? input.pickupTime! : BOT_QUOTE_TIME,
      times ? input.returnTime! : BOT_QUOTE_TIME,
    );
  const percent = input.extraHourPercent ?? null;
  const raw = input.exact ? { days: input.exact.days, extraHours: 0 } : quoteDaysBreakdown(startAt, endAt, percent);
  // Sin % de hora extra configurado, el resto se cobra como un día más
  // (`estimateQuoteTotal`): se informa así, como días completos.
  const breakdown = raw.extraHours > 0 && percent == null ? { days: raw.days + 1, extraHours: 0 } : raw;
  // Una entrada por día de calendario desde el retiro (igual que la grilla
  // del Calendario); `estimateQuoteTotal` cobra los primeros `breakdown.days`
  // y las horas extra con la tarifa del día siguiente (el de la devolución).
  const daySeasons = Array.from({ length: breakdown.days + (breakdown.extraHours > 0 ? 1 : 0) }, (_, i) =>
    seasonsForDayAndCar(input.seasonRows, new Date(startAt.getTime() + i * DAY_MS), input.wpCarId ?? null),
  );
  const todaySeasons = seasonsForDayAndCar(input.seasonRows, input.now, input.wpCarId ?? null);
  const estimate = estimateQuoteTotal(input.dailyRate, todaySeasons, daySeasons, breakdown, percent);
  if (!estimate) return null;
  // Descuento del medio de pago (−5 % transferencia/cripto, +5 % PayPal) sobre
  // el total con horas extra y traslado, como la web ajusta el total de la orden.
  const options = quotePriceOptions(
    estimate.total,
    breakdown.days,
    input.priceAdjustments ?? [],
    input.deliveryFee ?? 0,
    input.longRentalTiers ?? [],
  );
  return {
    listTotal: estimate.total,
    days: breakdown.days,
    extraHours: breakdown.extraHours,
    extraHoursCost: estimate.extraAmount,
    includedKm: input.kmPerDay != null && input.kmPerDay > 0 ? breakdown.days * input.kmPerDay : null,
    listPricePerDay: quotePricePerDay(estimate.total, breakdown.days),
    longRentalDiscount: options[0]?.longRental ?? null,
    prices: options.map((o) => ({
      paymentMethods: options.length > 1 ? priceOptionLabel(o) : "con cualquier medio de pago",
      total: o.total,
      pricePerDay: o.perDay,
      paymentDiscountPercent: o.paymentDiscountPercent,
    })),
  };
}

export type BlockingRental = { vehicleId: string | null; startAt: Date; endAt: Date };

/**
 * Filtra el catálogo contra las reservas que bloquean cada auto — pura,
 * testeada. Un auto queda ocupado si alguna reserva se solapa con el rango
 * ([startAt, endAt) contra [start, end)).
 */
export function filterAvailableVehicles<V extends AvailabilityVehicle>(
  vehicles: V[],
  blockingRentals: BlockingRental[],
  range: AvailabilityRange,
): V[] {
  const blockedIds = new Set(
    blockingRentals
      .filter((r) => r.vehicleId && r.startAt < range.endUtc && r.endAt > range.startUtc)
      .map((r) => r.vehicleId as string),
  );
  return vehicles.filter((v) => !blockedIds.has(v.id));
}

/** Estados de reserva que bloquean el auto (incluye el placeholder de service). */
const BLOCKING_STATUSES = ["reserved", "active", "out_of_service"] as const;

const MAX_AVAILABILITY_RESULTS = 8;

export type AvailabilityToolResult =
  | {
      ok: true;
      /** `quote` null = sin precio (auto sin tarifa, o `priceConfirmed` false). */
      /** `gearbox`/`type` de la flota (v156): null = sin dato / auto común. */
      available: { label: string; gearbox: string | null; type: string | null; quote: BotQuote | null }[];
      truncated: boolean;
      /** Supuestos de horario y lugar de los precios (`BOT_QUOTE_ASSUMPTIONS`). */
      quoteAssumptions: string;
      /** Descuentos por forma de pago, explícitos (transferencia/cripto de la web, efectivo de Medios de pago). */
      paymentDiscounts: BotPaymentDiscount[];
      /** Tramos de descuento por alquiler largo ("10 % desde 7 días, …"), o null si no hay. */
      longRentalDiscounts: string | null;
      /**
       * `false` si la fecha de retiro queda más allá de `MAX_PRICE_HORIZON_DAYS`
       * — en ese caso `quote` viaja en `null` a propósito (puede haber una
       * temporada/aumento todavía sin confirmar en VikRentCar para esas
       * fechas). El prompt le indica al bot qué decir en ese caso.
       */
      priceConfirmed: boolean;
      /**
       * Turno de entrega de la hora de retiro pedida (v282), solo si vino
       * `pickupTime`; null sin horarios. Es un aviso: la disponibilidad y el
       * precio no cambian aunque el turno esté lleno.
       */
      pickup_slot: PickupSlotStatus | null;
    }
  | { ok: false; error: string };

/**
 * Tool de disponibilidad del bot: catálogo activo (no archivado, no en
 * service) que no se solapa con ninguna reserva en el rango pedido.
 * `vehicleQuery` filtra por marca/modelo/apodo si el cliente pidió algo
 * puntual. Sin patente en la respuesta a propósito — es un chat, no hace
 * falta identificar la unidad física exacta antes de reservar.
 */
export type AvailabilityToolInput = {
  startDate: string;
  endDate: string;
  /** Horarios del cliente (HH:MM, v264): libre en ese horario y cotizado con horas extra. */
  pickupTime?: string;
  returnTime?: string;
  vehicleQuery?: string;
};

export async function checkAvailability(
  input: AvailabilityToolInput,
  /** Chat que consulta: su propio link de reserva no le ocupa el turno de entrega (v282). */
  ctx: { conversationId?: string | null } = {},
): Promise<AvailabilityToolResult> {
  const now = new Date();
  const parsed = parseAvailabilityRange(input.startDate, input.endDate, now);
  if (!parsed.ok) return parsed;
  const pickupTime = input.pickupTime?.trim() || undefined;
  const returnTime = input.returnTime?.trim() || undefined;
  const ranged = availabilityRangeWithTimes(input.startDate, input.endDate, pickupTime, returnTime, parsed.range);
  if (!ranged.ok) return ranged;
  const priceConfirmed = isPriceConfirmedForDate(parsed.range.startUtc, now);

  const query = input.vehicleQuery?.trim();
  const [adjustments, cash, tiers, pickupSlot] = await Promise.all([
    getPaymentPriceAdjustments(),
    getCashDiscount(),
    getLongRentalTiers(),
    // Con horarios, `ranged.range.startUtc` es el retiro a esa hora.
    pickupTime ? getPickupSlotStatus(ranged.range.startUtc, { now, ignoreHoldsOfConversationId: ctx.conversationId }) : null,
  ]);
  const available = await findAvailableVehicles(
    { ...input, pickupTime, returnTime, range: ranged.range, priceConfirmed, now },
    query
      ? {
          OR: [
            { brand: { contains: query, mode: "insensitive" } },
            { model: { contains: query, mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
          ],
        }
      : {},
  );

  return {
    ok: true,
    available: available.slice(0, MAX_AVAILABILITY_RESULTS).map(({ vehicle, quote }) => ({
      label: vehicleBrandModel(vehicle),
      gearbox: transmissionLabel(vehicleTransmission(vehicle)),
      type: vehicleTypeLabel(vehicle),
      quote,
    })),
    truncated: available.length > MAX_AVAILABILITY_RESULTS,
    quoteAssumptions: pickupTime && returnTime ? botQuoteAssumptionsWithTimes(pickupTime, returnTime) : BOT_QUOTE_ASSUMPTIONS,
    paymentDiscounts: botPaymentDiscounts(webPaymentDiscounts(adjustments), cash),
    longRentalDiscounts: formatLongRentalTiers(tiers),
    priceConfirmed,
    pickup_slot: pickupSlot,
  };
}

/**
 * Autos libres en el rango con su cotización, del más barato al más caro. Lo
 * comparten la tool del bot y el panel de la consulta en el chat.
 */
export async function findAvailableVehicles(
  input: {
    startDate: string;
    endDate: string;
    /** Horarios (HH:MM) para cotizar con horas extra (v264); sin ellos, 09:00 y 09:00. */
    pickupTime?: string;
    returnTime?: string;
    range: AvailabilityRange;
    priceConfirmed: boolean;
    now: Date;
    /** Los bloqueos de links de esta conversación no le ocultan el auto a ella misma (v172). */
    ignoreHoldsOfConversationId?: string | null;
  },
  where: Prisma.VehicleWhereInput = {},
) {
  const vehicles = await prisma.vehicle.findMany({
    where: { archivedAt: null, status: { not: "out_of_service" }, ...where },
    select: {
      id: true,
      brand: true,
      model: true,
      name: true,
      dailyRate: true,
      wpCarId: true,
      transmission: true,
      isSuv: true,
      isTruck: true,
    },
  });
  if (vehicles.length === 0) return [];

  const vehicleIds = vehicles.map((v) => v.id);
  const [rentals, holds, blocks, seasonRates, priceAdjustments, longRentalTiers, conditions] = await Promise.all([
    prisma.rental.findMany({
      where: { vehicleId: { in: vehicleIds }, status: { in: [...BLOCKING_STATUSES] } },
      select: { vehicleId: true, startAt: true, endAt: true },
    }),
    // Pre-reservas de links del bot vigentes: bloquean el auto igual que una reserva (v172).
    prisma.rentalQuote.findMany({
      where: {
        vehicleId: { in: vehicleIds },
        ...activeHoldWhere(input.now),
        ...(input.ignoreHoldsOfConversationId
          ? { OR: [{ conversationId: null }, { conversationId: { not: input.ignoreHoldsOfConversationId } }] }
          : {}),
      },
      select: { vehicleId: true, startAt: true, endAt: true },
    }),
    // Bloqueos del auto (v198): service, uso propio…
    prisma.vehicleBlock.findMany({
      where: { vehicleId: { in: vehicleIds }, ...activeBlockWhere() },
      select: { vehicleId: true, startAt: true, endAt: true },
    }),
    prisma.seasonRate.findMany({
      select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true },
    }),
    getPaymentPriceAdjustments(),
    getLongRentalTiers(),
    prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { extraHourPercent: true, kmPerDay: true } }),
  ]);
  const seasonRows: SeasonRateRow[] = seasonRates.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) }));

  return filterAvailableVehicles(
    vehicles.map((v) => ({ ...v, dailyRate: v.dailyRate != null ? Number(v.dailyRate) : null })),
    [...rentals, ...holds, ...blocks],
    input.range,
  )
    .map((v) => ({
      vehicle: v,
      quote: input.priceConfirmed
        ? estimateBotQuote({
            dailyRate: v.dailyRate,
            wpCarId: v.wpCarId ?? null,
            seasonRows,
            startDate: input.startDate,
            endDate: input.endDate,
            pickupTime: input.pickupTime,
            returnTime: input.returnTime,
            now: input.now,
            priceAdjustments,
            longRentalTiers,
            extraHourPercent: conditions?.extraHourPercent ?? null,
            kmPerDay: conditions?.kmPerDay ?? null,
          })
        : null,
    }))
    .sort(
      (a, b) =>
        (a.quote?.listTotal ?? a.vehicle.dailyRate ?? Infinity) - (b.quote?.listTotal ?? b.vehicle.dailyRate ?? Infinity),
    );
}
