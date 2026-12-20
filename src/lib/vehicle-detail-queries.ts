import "server-only";
import { prisma } from "@/lib/prisma";
import { KM_CORRECTION_SELECT } from "@/lib/inspection-km";

export async function getVehicleDetail(id: string) {
  return prisma.vehicle.findUnique({
    where: { id },
    include: {
      competitorCategory: { select: { label: true } },
      ownerContracts: { orderBy: { createdAt: "desc" } },
      rentals: {
        orderBy: { startAt: "desc" },
        include: { inspections: { select: { type: true, km: true, kmCorrections: KM_CORRECTION_SELECT } } },
      },
      inspections: {
        orderBy: { createdAt: "asc" },
        include: {
          // startAt/endAt (fecha real de retiro/devolución) para el gráfico de
          // km: createdAt es cuándo se CARGÓ la inspección en Andes, que para
          // alquileres viejos cargados tarde (backfill) no coincide con la
          // fecha real del evento — ver KmChart.
          rental: { select: { clientName: true, startAt: true, endAt: true } },
          kmCorrections: KM_CORRECTION_SELECT,
        },
      },
      damages: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          posX: true,
          posY: true,
          description: true,
          photoUrl: true,
          repaired: true,
          createdAt: true,
          repairedAt: true,
          reportedByName: true,
          repairedByName: true,
        },
      },
      maintenanceLogs: {
        orderBy: { date: "desc" },
        include: {
          // Reserva del service/arreglo (si se creó desde "Marcar
          // service/arreglo"): sus notas se muestran en el registro.
          rental: {
            select: {
              id: true,
              bookingNote: true,
              teamNotes: {
                orderBy: { createdAt: "asc" },
                select: { id: true, text: true, createdByName: true, createdAt: true, resolvedAt: true, resolvedByName: true },
              },
            },
          },
        },
      },
      gpsDevices: { select: { identifier: true }, orderBy: { identifier: "asc" } },
      teamNotes: {
        orderBy: { createdAt: "desc" },
      },
    },
  });
}

export type VehicleDetail = NonNullable<Awaited<ReturnType<typeof getVehicleDetail>>>;
