import "server-only";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { currentDayRate } from "@/lib/day-rate";
import { getDayRates } from "@/lib/day-rate-server";
import { getDashboardData } from "@/lib/dashboard";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { transmissionLabel, vehicleTransmission, vehicleTypeLabel } from "@/lib/vehicle-specs";
import {
  BOT_QUOTE_ASSUMPTIONS,
  availabilityRangeWithTimes,
  botQuoteAssumptionsWithTimes,
  MAX_AVAILABILITY_HORIZON_DAYS,
  MAX_AVAILABILITY_RANGE_DAYS,
  findAvailableVehicles,
  isPriceConfirmedForDate,
  parseAvailabilityRange,
} from "@/lib/whatsapp/bot/availability";
import { appUrl, dayKey, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";
import { MAX_DELIVERIES_PER_SLOT, PICKUP_SLOT_MINUTES } from "@/lib/pickup-slots";
import { getPickupSlotStatus } from "@/lib/pickup-slots-server";

/**
 * Flota para agentes (v166): autos con su estado, disponibilidad por fechas
 * (la misma cuenta que usa el bot de WhatsApp y el panel de la consulta) y
 * las alertas del Home.
 */

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

const VEHICLE_SELECT = {
  id: true,
  brand: true,
  model: true,
  name: true,
  plate: true,
  year: true,
  color: true,
  status: true,
  ownership: true,
  ownerName: true,
  currentKm: true,
  nextServiceKm: true,
  fuelLevels: true,
  dailyRate: true,
  wpCarId: true,
  transmission: true,
  isSuv: true,
  isTruck: true,
  archivedAt: true,
} satisfies Prisma.VehicleSelect;

const listVehicles = defineTool({
  name: "list_vehicles",
  title: "Flota",
  description:
    "Autos de la flota con su estado de hoy (available = libre, rented = alquilado, out_of_service = en service o arreglo), km, próximo service, tarifa diaria de la web (pesos, con la temporada de hoy), el alquiler en curso y la próxima reserva. Incluye los autos de terceros (ownership third_party) salvo que se pida solo la flota propia.",
  input: z.object({
    ownership: z.enum(["all", "own", "third_party"]).default("all"),
    status: z.enum(["available", "rented", "out_of_service"]).optional().describe("Solo los autos en ese estado"),
    include_archived: z.boolean().default(false).describe("Incluir los autos dados de baja"),
  }),
  async run(args) {
    const vehicles = await prisma.vehicle.findMany({
      where: {
        ...(args.include_archived ? {} : { archivedAt: null }),
        ...(args.ownership === "all" ? {} : { ownership: args.ownership }),
        ...(args.status ? { status: args.status } : {}),
      },
      orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { brand: "asc" }, { model: "asc" }],
      select: VEHICLE_SELECT,
    });
    const now = new Date();
    const dayRates = await getDayRates();
    const rentals = vehicles.length
      ? await prisma.rental.findMany({
          where: {
            vehicleId: { in: vehicles.map((v) => v.id) },
            OR: [{ status: "active" }, { status: "reserved", startAt: { gte: now } }],
          },
          orderBy: { startAt: "asc" },
          select: { id: true, vehicleId: true, status: true, clientName: true, wpBookingId: true, startAt: true, endAt: true },
        })
      : [];
    const rentalView = (r: (typeof rentals)[number]) => ({
      id: r.id,
      booking_id: r.wpBookingId,
      client: r.clientName,
      pickup_at: when(r.startAt),
      return_at: when(r.endAt),
    });
    return {
      count: vehicles.length,
      vehicles: vehicles.map((v) => {
        const current = rentals.find((r) => r.vehicleId === v.id && r.status === "active");
        const next = rentals.find((r) => r.vehicleId === v.id && r.status === "reserved");
        return {
          id: v.id,
          brand_model: vehicleBrandModel(v),
          nickname: v.name,
          plate: v.plate,
          year: v.year,
          color: v.color,
          gearbox: transmissionLabel(vehicleTransmission(v)),
          type: vehicleTypeLabel(v),
          status: v.status,
          ownership: v.ownership,
          owner_name: v.ownership === "third_party" ? v.ownerName : null,
          km: v.currentKm,
          next_service_km: v.nextServiceKm,
          km_to_service: v.nextServiceKm != null ? v.nextServiceKm - v.currentKm : null,
          daily_rate: currentDayRate(v, dayRates, now),
          archived: v.archivedAt != null,
          current_rental: current ? rentalView(current) : null,
          next_booking: next ? rentalView(next) : null,
          url: appUrl(`/vehicles/${v.id}`),
        };
      }),
    };
  },
});

const checkAvailability = defineTool({
  name: "check_availability",
  title: "Autos libres para unas fechas",
  description: `Qué autos están libres entre dos fechas, con la cotización de la web (la misma que usa el bot de WhatsApp y el presupuestador del Calendario). Sin horarios, el auto tiene que estar libre los días completos; con pickup_time y return_time se respeta el horario y la cotización suma las horas extra al % de Configuración → Condiciones (extra_hours, extra_hours_cost); desde el tope (5 h con el 20 %) cobra un día completo más (billable_days). included_km = billable_days × km por día. Con pickup_time trae pickup_slot: el turno fijo de ${PICKUP_SLOT_MINUTES} minutos de esa hora (HH:00 o HH:30), cuántas entregas ya tiene (reservas vigentes y links de reserva activos; las devoluciones no cuentan), si llegó al tope de ${MAX_DELIVERIES_PER_SLOT} (is_full) y el próximo turno libre de ese día (next_available_slot); es un aviso, no cambia la disponibilidad. El retiro no puede ser en el pasado ni más de ${MAX_AVAILABILITY_HORIZON_DAYS} días adelante, y el rango no puede superar ${MAX_AVAILABILITY_RANGE_DAYS} días. Del más barato al más caro.`,
  input: z.object({
    from: dayKey("Fecha de retiro"),
    to: dayKey("Fecha de devolución"),
    pickup_time: z.string().regex(HH_MM, "Formato HH:mm").optional().describe("Hora de retiro (HH:mm, Mendoza)"),
    return_time: z.string().regex(HH_MM, "Formato HH:mm").optional().describe("Hora de devolución (HH:mm, Mendoza)"),
    vehicle_query: z.string().trim().max(60).optional().describe("Filtrar por marca, modelo o apodo"),
  }),
  async run(args) {
    if (!!args.pickup_time !== !!args.return_time) throw new ToolInputError("Mandá las dos horas (pickup_time y return_time) o ninguna.");
    const now = new Date();
    const parsed = parseAvailabilityRange(args.from, args.to, now);
    if (!parsed.ok) throw new ToolInputError(parsed.error);
    const ranged = availabilityRangeWithTimes(args.from, args.to, args.pickup_time, args.return_time, parsed.range);
    if (!ranged.ok) throw new ToolInputError(ranged.error);
    const priceConfirmed = isPriceConfirmedForDate(parsed.range.startUtc, now);
    const query = args.vehicle_query;
    const [available, pickupSlot] = await Promise.all([
      // Con horarios, la cotización suma las horas extra (o el día extra desde el tope), v264.
      findAvailableVehicles(
        {
          startDate: args.from,
          endDate: args.to,
          pickupTime: args.pickup_time,
          returnTime: args.return_time,
          range: ranged.range,
          priceConfirmed,
          now,
        },
        query
          ? {
              OR: [
                { brand: { contains: query, mode: "insensitive" } },
                { model: { contains: query, mode: "insensitive" } },
                { name: { contains: query, mode: "insensitive" } },
              ],
            }
          : {},
      ),
      // Turno de entrega de la hora de retiro (v282): `ranged.range.startUtc` es el retiro a esa hora.
      args.pickup_time ? getPickupSlotStatus(ranged.range.startUtc, { now }) : null,
    ]);
    const plates = new Map(
      (
        await prisma.vehicle.findMany({
          where: { id: { in: available.map((a) => a.vehicle.id) } },
          select: { id: true, plate: true },
        })
      ).map((v) => [v.id, v.plate]),
    );
    return {
      from: args.from,
      to: args.to,
      // Sin precio más allá de la ventana confirmada: puede haber una temporada todavía sin cargar en la web.
      price_confirmed: priceConfirmed,
      quote_assumptions:
        args.pickup_time && args.return_time
          ? botQuoteAssumptionsWithTimes(args.pickup_time, args.return_time)
          : BOT_QUOTE_ASSUMPTIONS,
      pickup_slot: pickupSlot,
      count: available.length,
      available: available.map(({ vehicle, quote }) => ({
        id: vehicle.id,
        brand_model: vehicleBrandModel(vehicle),
        nickname: vehicle.name,
        plate: plates.get(vehicle.id) ?? null,
        gearbox: transmissionLabel(vehicleTransmission(vehicle)),
        type: vehicleTypeLabel(vehicle),
        daily_rate: vehicle.dailyRate,
        quote: quote
          ? {
              days: quote.days,
              billable_days: quote.days,
              extra_hours: quote.extraHours,
              extra_hours_cost: quote.extraHoursCost,
              included_km: quote.includedKm,
              list_total: quote.listTotal,
              list_price_per_day: quote.listPricePerDay,
              long_rental_discount: quote.longRentalDiscount,
              prices: quote.prices.map((p) => ({
                payment_methods: p.paymentMethods,
                total: p.total,
                price_per_day: p.pricePerDay,
                payment_discount_percent: p.paymentDiscountPercent,
              })),
            }
          : null,
      })),
    };
  },
});

const getAlerts = defineTool({
  name: "get_alerts",
  title: "Alertas del día",
  description:
    "Las alertas del Home: devoluciones vencidas sin registrar, services próximos o vencidos (flota propia), reservas confirmadas sin auto asignado (y si es porque no queda ninguna unidad libre de ese modelo), reservas que retiran en las próximas 24 h un auto que todavía no volvió de un alquiler vencido y alquileres terminados con saldo pendiente. Más el conteo de la flota propia (alquilados, libres, fuera de servicio).",
  input: z.object({}),
  async run() {
    const { fleet, alerts } = await getDashboardData();
    return {
      as_of: when(new Date()),
      fleet: { rented: fleet.counts.rented, available: fleet.counts.available, out_of_service: fleet.counts.outOfService },
      overdue_returns: alerts.overdueReturns.map((r) => ({
        rental_id: r.id,
        booking_id: r.wpBookingId,
        client: r.clientName,
        phone: r.clientPhone,
        vehicle: r.vehicle ? { brand_model: vehicleBrandModel(r.vehicle), plate: r.vehicle.plate } : null,
        return_at: when(r.endAt),
      })),
      return_conflicts: alerts.returnConflicts.map((c) => ({
        rental_id: c.id,
        client: c.clientName,
        pickup_at: when(c.startAt),
        vehicle: { brand_model: vehicleBrandModel(c.vehicle), plate: c.vehicle.plate },
        late_rental_id: c.late.id,
        late_client: c.late.clientName,
        late_return_due_at: when(c.late.endAt),
      })),
      services: alerts.upcomingServices.map((v) => ({
        vehicle_id: v.id,
        brand_model: vehicleBrandModel(v),
        plate: v.plate,
        km: v.currentKm,
        next_service_km: v.nextServiceKm,
        overdue: v.overdue,
        critical: v.critical,
      })),
      unassigned_bookings: alerts.unassigned.map((r) => ({
        rental_id: r.id,
        booking_id: r.wpBookingId,
        client: r.clientName,
        booked_model: r.bookingModel,
        pickup_at: when(r.startAt),
        no_unit_available: r.noAvailability,
      })),
      unpaid_finished: alerts.unpaidFinished.map((r) => ({
        rental_id: r.id,
        booking_id: r.bookingId,
        client: r.clientName,
        vehicle: r.vehicleLabel,
        returned_at: when(r.endAt),
        total: r.total,
        paid: r.paid,
        balance: r.balance,
      })),
    };
  },
});

export const FLEET_TOOLS = [listVehicles, checkAvailability, getAlerts];
