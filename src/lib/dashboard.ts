import "server-only";
import { prisma } from "@/lib/prisma";
import { getUnpaidFinishedRentals } from "@/lib/cash";
import { rentalsWithoutAvailability } from "@/lib/sync/unit-assignment";
import { getReturnConflicts } from "@/lib/rental-return-conflicts";
import { serviceOverdueSeverity, isServiceAlertSnoozed, DEFAULT_SERVICE_OVERDUE_RED_PERCENT } from "@/lib/service-alerts";

const SERVICE_KM_THRESHOLD = 500; // avisar cuando falten ≤ 500 km para el service

/**
 * Datos agregados para el dashboard (§4.3). A propósito **sin caché** (a
 * diferencia de getReports en reports.ts): esto es el estado operativo del
 * día — un empleado que acaba de cerrar una devolución necesita verla
 * reflejada al instante, no hasta 60s después. Además las queries ya están
 * acotadas por su naturaleza (flota chica, filtros de estado), así que el
 * costo de recalcular en cada carga es bajo. Las entregas/devoluciones del
 * día viven en la Agenda (`agenda-queries.ts`), no acá.
 */
export async function getDashboardData() {
  const now = new Date();

  const [
    rented,
    available,
    outOfService,
    overdueReturns,
    serviceCandidates,
    unassigned,
    staleReservations,
    conditionSettings,
    unpaidFinished,
  ] = await Promise.all([
    prisma.rental.findMany({
      where: { status: "active" },
      include: { vehicle: true },
      orderBy: { endAt: "asc" },
    }),
    // "Flota" (disponibles/fuera de servicio) y el service-due de abajo son
    // conceptos de la flota PROPIA — un auto de tercero no lo mantiene ni
    // lo administra MDZ Rent a Car. "Alquilados" (`rented` más abajo) sí
    // incluye terceros: es actividad del día, no inventario.
    prisma.vehicle.findMany({ where: { ownership: "own", status: "available", archivedAt: null }, orderBy: [{ brand: "asc" }, { model: "asc" }] }),
    prisma.vehicle.findMany({ where: { ownership: "own", status: "out_of_service", archivedAt: null }, orderBy: [{ brand: "asc" }, { model: "asc" }] }),
    // Alertas: devoluciones vencidas sin registrar.
    prisma.rental.findMany({
      where: { status: "active", endAt: { lt: now } },
      include: { vehicle: true },
      orderBy: { endAt: "asc" },
    }),
    prisma.vehicle.findMany({ where: { ownership: "own", nextServiceKm: { not: null }, archivedAt: null } }),
    prisma.rental.findMany({
      // Solo confirmadas: una standby sin confirmar es prematura para asignarle
      // unidad; se ve igual en el calendario/listado en naranja.
      // Las vencidas van en "Reservas vencidas sin entregar" (v188), no acá.
      where: { status: "reserved", vehicleId: null, bookingConfirmed: true, endAt: { gte: now } },
      orderBy: { startAt: "asc" },
    }),
    // Reservas que siguen "reservadas" con la devolución ya pasada: nunca se
    // entregaron ni se cancelaron (no-shows, duplicados). Un admin las cancela,
    // las fusiona o las borra desde el detalle (v188).
    prisma.rental.findMany({
      where: { status: "reserved", endAt: { lt: now } },
      include: { vehicle: true, webHold: { select: { wpOrderId: true } } },
      orderBy: { startAt: "asc" },
    }),
    prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { serviceOverdueRedPercent: true } }),
    getUnpaidFinishedRentals(),
  ]);

  const serviceRedPercent = conditionSettings?.serviceOverdueRedPercent ?? DEFAULT_SERVICE_OVERDUE_RED_PERCENT;
  const upcomingServices = serviceCandidates
    .filter((v) => v.nextServiceKm != null && v.currentKm >= v.nextServiceKm - SERVICE_KM_THRESHOLD)
    // Pospuesta desde el Home ("Posponer"): no se muestra hasta que se cumpla
    // el km o la fecha elegidos (tampoco en el resumen diario por email).
    .filter((v) => !isServiceAlertSnoozed(v, now))
    .sort((a, b) => (a.nextServiceKm! - a.currentKm) - (b.nextServiceKm! - b.currentKm))
    .map((v) => {
      const overdue = v.currentKm >= v.nextServiceKm!;
      // "critical" (rojo) solo una vez vencido y por encima de la gracia
      // configurable; "próximo" (todavía no vencido) siempre queda en ámbar.
      const critical =
        overdue &&
        serviceOverdueSeverity(v.currentKm, v.nextServiceKm!, v.serviceIntervalKm, serviceRedPercent) === "red";
      return { ...v, overdue, critical };
    });

  // Reservas sin vehículo porque no queda ninguna unidad libre de su modelo en
  // esas fechas (el sync no pudo asignarla, v133): se muestran aparte.
  const noAvailabilityIds = await rentalsWithoutAvailability(unassigned);
  // Reservas que esperan un auto que no volvió (v288): el sync les deja el
  // auto en vez de sacárselo, y el aviso va acá.
  const returnConflicts = await getReturnConflicts({ now });
  const unassignedAlerts = unassigned.map((r) => ({ ...r, noAvailability: noAvailabilityIds.has(r.id) }));

  return {
    fleet: {
      rented,
      available,
      outOfService,
      counts: { rented: rented.length, available: available.length, outOfService: outOfService.length },
    },
    alerts: { overdueReturns, returnConflicts, upcomingServices, unassigned: unassignedAlerts, staleReservations, unpaidFinished },
  };
}
