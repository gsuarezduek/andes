/**
 * Crea un link de reserva del bot (v172): una pre-reserva (`RentalQuote` con
 * `bookingToken`) que bloquea una unidad del modelo pedido durante
 * `WhatsAppBotConfig.bookingLinkMinutes` y lleva a la web con todo cargado.
 *
 * Disponibilidad y precio salen de las mismas funciones que `check_availability`
 * (`findAvailableVehicles`, `estimateBotQuote`) y del traslado del
 * presupuestador (`quoteDeliveryFee`). El precio que se cobra es el que
 * calcula la web al abrir el link; este es el que el bot le dice al cliente.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { formatDateInput, formatTime } from "@/lib/datetime";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { buildQuoteRange, quoteDaysBreakdown } from "@/lib/quote-estimate";
import type { SeasonRateRow } from "@/lib/calendar";
import { getLocationCatalog } from "@/lib/location-catalog";
import { defaultPlaceId, placesForCar, quoteDeliveryFee, type LocationPlace } from "@/lib/location-fees";
import { placeCode } from "@/lib/place-code";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
import { getLongRentalTiers } from "@/lib/long-rental-settings";
import {
  estimateBotQuote,
  findAvailableVehicles,
  isPriceConfirmedForDate,
  parseAvailabilityRange,
  type BotQuotePrice,
} from "@/lib/whatsapp/bot/availability";
import { activeHoldWhere, webBookingDays, webBookingUrl } from "@/lib/booking-links/web";
import { overlappingBlockWhere } from "@/lib/vehicle-blocks/core";
import type { PickupSlotStatus } from "@/lib/pickup-slots";
import { getPickupSlotStatus } from "@/lib/pickup-slots-server";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Candado de la base para que dos links simultáneos no tomen la misma unidad. */
const BOOKING_LINK_LOCK_KEY = 172_001;
const TOKEN_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type BookingLinkRequest = {
  /** Modelo tal como lo nombró check_availability (ej. "Renault Logan Life 1.6") o una parte ("Logan"). */
  vehicle: string;
  pickupDate: string;
  pickupTime: string;
  returnDate: string;
  returnTime: string;
  /** Lugar como lo dijo el cliente ("oficina", "aeropuerto", "hotel"); vacío = la oficina. */
  pickupPlace?: string;
  returnPlace?: string;
  language?: "es" | "en";
};

export type BookingLinkContext = {
  /** Chat del que sale el link; null en el Playground. */
  conversationId: string | null;
  isTest: boolean;
};

export type BookingLinkResult =
  | {
      ok: true;
      url: string;
      expiresInMinutes: number;
      /** Hora de Mendoza en que vence el link y se libera el auto. */
      expiresAt: string;
      vehicle: string;
      pickup: string;
      return: string;
      pickupPlace: string;
      returnPlace: string;
      days: number;
      /** Precios por medio de pago, con el traslado incluido; null si la fecha está fuera de la ventana de precio confirmado. */
      prices: BotQuotePrice[] | null;
      deliveryFee: number;
      /**
       * Con 1 a 4 horas extra (v264): la web no cobra por hora, cobra el día
       * completo — verificado en mdzrentacar.com el 2026-12-21. Aviso para que
       * el bot no contradiga sin explicar la cotización con horas extra de
       * check_availability. null si no hay diferencia.
       */
      extraHoursNote: string | null;
      /**
       * Turno de entrega del retiro (v282), solo informativo: un turno lleno
       * nunca frena el link (el cliente que insiste reserva igual).
       */
      pickup_slot: PickupSlotStatus;
    }
  | { ok: false; error: string };

function token(): string {
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => TOKEN_ALPHABET[b % TOKEN_ALPHABET.length]).join("");
}

const normalize = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Lugar que nombró el cliente entre los que ofrece el modelo. Varios modelos
 * ofrecen "Aeropuerto … Auto" y "… Camioneta" a la vez: con más de una
 * coincidencia, gana la del tipo de vehículo.
 */
export function resolvePlace(
  places: LocationPlace[],
  text: string | undefined,
  isTruck: boolean,
): { ok: true; place: LocationPlace } | { ok: false; error: string } {
  const wanted = normalize(text ?? "");
  if (!wanted) {
    const id = defaultPlaceId(places);
    const place = places.find((p) => p.id === id);
    return place ? { ok: true, place } : { ok: false, error: "No hay lugares de retiro cargados para ese auto." };
  }
  const exact = places.filter((p) => normalize(p.name) === wanted);
  const partial = exact.length > 0 ? exact : places.filter((p) => normalize(p.name).includes(wanted) || wanted.includes(normalize(p.name)));
  const byCode = partial.length > 0 ? partial : places.filter((p) => placeCode(p.name) === placeCode(text));
  if (byCode.length === 0) {
    return { ok: false, error: `No encuentro el lugar "${text}". Para ese auto los lugares son: ${places.map((p) => p.name).join(", ")}.` };
  }
  const typeWord = isTruck ? "camioneta" : "auto";
  const place = byCode.find((p) => normalize(p.name).includes(typeWord)) ?? byCode[0];
  if (placeCode(place.name) === "OTR") {
    return { ok: false, error: "Ese lugar se cotiza aparte: no se puede reservar por link. Derivá a una persona." };
  }
  return { ok: true, place };
}

export async function createBookingLink(req: BookingLinkRequest, ctx: BookingLinkContext): Promise<BookingLinkResult> {
  const now = new Date();
  if (!TIME.test(req.pickupTime) || !TIME.test(req.returnTime)) {
    return { ok: false, error: "Faltan los horarios: pedile al cliente la hora de retiro y de devolución (formato HH:MM)." };
  }
  const parsed = parseAvailabilityRange(req.pickupDate, req.returnDate, now);
  if (!parsed.ok) return parsed;
  const { startAt, endAt } = buildQuoteRange(req.pickupDate, req.returnDate, req.pickupTime, req.returnTime);
  if (startAt <= now) return { ok: false, error: "El horario de retiro ya pasó." };
  if (endAt <= startAt) return { ok: false, error: "La devolución tiene que ser después del retiro." };

  const query = normalize(req.vehicle);
  if (query.length < 2) return { ok: false, error: "Decime qué auto quiere el cliente." };

  const [available, catalog, config, seasonRates, priceAdjustments, longRentalTiers, conditions, pickupSlot] = await Promise.all([
    findAvailableVehicles({
      startDate: req.pickupDate,
      endDate: req.returnDate,
      range: { startUtc: startAt, endUtc: endAt },
      priceConfirmed: false,
      now,
      ignoreHoldsOfConversationId: ctx.conversationId,
    }),
    getLocationCatalog(),
    prisma.whatsAppBotConfig.findUnique({ where: { id: 1 }, select: { bookingLinkMinutes: true } }),
    prisma.seasonRate.findMany({ select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true } }),
    getPaymentPriceAdjustments(),
    getLongRentalTiers(),
    prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { extraHourPercent: true } }),
    // Sin contar el link anterior de este chat: el nuevo lo reemplaza.
    getPickupSlotStatus(startAt, { now, ignoreHoldsOfConversationId: ctx.conversationId }),
  ]);

  // Mismo nombre que devuelve check_availability, o una parte del modelo.
  const matches = available.filter(({ vehicle: v }) => {
    const label = normalize(vehicleBrandModel(v));
    const model = normalize(v.model);
    return label === query || label.includes(query) || query.includes(model) || (v.name ? normalize(v.name) === query : false);
  });
  const withModel = matches.filter((m) => m.vehicle.wpCarId != null);
  if (withModel.length === 0) {
    return {
      ok: false,
      error: matches.length > 0
        ? "Ese auto no se reserva por la web. Derivá a una persona."
        : `No hay un "${req.vehicle}" libre en esas fechas y horarios. Volvé a consultar check_availability.`,
    };
  }
  const models = [...new Set(withModel.map((m) => m.vehicle.wpCarId))];
  if (models.length > 1) {
    const names = [...new Set(withModel.map((m) => vehicleBrandModel(m.vehicle)))];
    return { ok: false, error: `Hay más de un modelo que coincide (${names.join(", ")}). Preguntale cuál y volvé a llamar con el nombre exacto.` };
  }
  const { vehicle } = withModel[0];
  const wpCarId = vehicle.wpCarId!;

  const pickup = resolvePlace(placesForCar(catalog, wpCarId, "pickup"), req.pickupPlace, vehicle.isTruck);
  if (!pickup.ok) return pickup;
  const ret = resolvePlace(placesForCar(catalog, wpCarId, "return"), req.returnPlace ?? req.pickupPlace, vehicle.isTruck);
  if (!ret.ok) return ret;

  const days = webBookingDays(startAt, endAt);
  const extraPercent = conditions?.extraHourPercent ?? null;
  const andes = quoteDaysBreakdown(startAt, endAt, extraPercent);
  const extraHoursNote =
    extraPercent != null && andes.extraHours > 0 && days > andes.days
      ? `La web no cobra horas extra: por las ${andes.extraHours} h de más cobra ${days} días completos. Este precio (el del link) es el que va a pagar; si prefiere, devolviendo a las ${formatTime(startAt)} no paga ese día.`
      : null;
  const deliveryFee = quoteDeliveryFee(catalog, pickup.place.id, ret.place.id, days);
  const seasonRows: SeasonRateRow[] = seasonRates.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) }));
  const quote = isPriceConfirmedForDate(startAt, now)
    ? estimateBotQuote({
        dailyRate: vehicle.dailyRate,
        wpCarId,
        seasonRows,
        startDate: req.pickupDate,
        endDate: req.returnDate,
        now,
        priceAdjustments,
        longRentalTiers,
        exact: { startAt, endAt, days },
        deliveryFee,
      })
    : null;

  const minutes = config?.bookingLinkMinutes ?? 30;
  const holdUntil = new Date(now.getTime() + minutes * 60_000);
  const bookingToken = token();
  const conversation = ctx.conversationId
    ? await prisma.whatsAppConversation.findUnique({
        where: { id: ctx.conversationId },
        select: { customer: { select: { name: true } } },
      })
    : null;

  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOKING_LINK_LOCK_KEY})`;
    // Un link vigente por chat: el nuevo reemplaza al anterior (y libera ese auto).
    await tx.rentalQuote.updateMany({
      where: {
        ...activeHoldWhere(now, { includeTests: true }),
        ...(ctx.conversationId ? { conversationId: ctx.conversationId } : { conversationId: null, isTest: true }),
      },
      data: { holdUntil: now },
    });
    // Revisar de nuevo con el candado tomado: otra reserva o pre-reserva pudo entrar recién.
    const [rentalClash, holdClash, blockClash] = await Promise.all([
      tx.rental.findFirst({
        where: {
          vehicleId: vehicle.id,
          status: { in: ["reserved", "active", "out_of_service"] },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { id: true },
      }),
      tx.rentalQuote.findFirst({
        where: { vehicleId: vehicle.id, startAt: { lt: endAt }, endAt: { gt: startAt }, ...activeHoldWhere(now) },
        select: { id: true },
      }),
      // Bloqueo del auto (v198): service, uso propio…
      tx.vehicleBlock.findFirst({
        where: { vehicleId: vehicle.id, ...overlappingBlockWhere(startAt, endAt) },
        select: { id: true },
      }),
    ]);
    if (rentalClash || holdClash || blockClash) return null;
    return tx.rentalQuote.create({
      data: {
        vehicleId: vehicle.id,
        startAt,
        endAt,
        clientName: conversation?.customer?.name?.trim() || null,
        note: null,
        estimatedTotal: quote?.listTotal ?? null,
        pickupPlaceId: pickup.place.id,
        pickupPlaceName: pickup.place.name,
        returnPlaceId: ret.place.id,
        returnPlaceName: ret.place.name,
        deliveryFee,
        conversationId: ctx.conversationId,
        createdById: null,
        createdByName: ctx.isTest ? "Bot de WhatsApp (prueba)" : "Bot de WhatsApp",
        bookingToken,
        bookingUrl: webBookingUrl({
          wpCarId,
          startAt,
          endAt,
          pickupPlaceId: pickup.place.id,
          returnPlaceId: ret.place.id,
          token: bookingToken,
        }),
        bookingLang: req.language === "en" ? "en" : "es",
        wpCarId,
        holdUntil,
        isTest: ctx.isTest,
      },
    });
  });
  if (!created) {
    return { ok: false, error: "Ese auto se acaba de ocupar. Volvé a consultar check_availability." };
  }

  const when = (d: Date) => `${formatDateInput(d).split("-").reverse().join("/")} ${formatTime(d)}`;
  return {
    ok: true,
    url: `${env.appUrl}/r/${bookingToken}`,
    expiresInMinutes: minutes,
    expiresAt: formatTime(holdUntil),
    vehicle: vehicleBrandModel(vehicle),
    pickup: when(startAt),
    return: when(endAt),
    pickupPlace: pickup.place.name,
    returnPlace: ret.place.name,
    days,
    prices: quote?.prices ?? null,
    deliveryFee,
    extraHoursNote,
    pickup_slot: pickupSlot,
  };
}
