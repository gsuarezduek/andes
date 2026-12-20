"use server";

import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { KM_CORRECTION_SELECT, effectiveKm } from "@/lib/inspection-km";

const schema = z.object({
  km: z.number().int().min(0).max(2_000_000),
  reason: z.string().trim().min(1).max(300),
});

/**
 * Corrige el km de una inspección firmada (v259). La inspección no se toca
 * (es inmutable): queda una `InspectionKmCorrection` con autor y motivo, y
 * desde ahí manda ese km en el gráfico, los km recorridos, Reportes y la
 * devolución pendiente. Si el km actual del auto salió de esta lectura, se
 * corrige también. Solo admins.
 */
export async function correctInspectionKm(
  inspectionId: string,
  input: { km: number; reason: string },
): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!hasAdminAccess(user.role)) return { error: "Solo un admin puede corregir el kilometraje." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "Ingresá un kilometraje válido y el motivo." };

  const inspection = await prisma.inspection.findUnique({
    where: { id: inspectionId },
    select: {
      km: true,
      rentalId: true,
      vehicleId: true,
      vehicle: { select: { currentKm: true } },
      kmCorrections: KM_CORRECTION_SELECT,
    },
  });
  if (!inspection) return { error: "La inspección no existe." };

  const previousKm = effectiveKm(inspection);
  const { km, reason } = parsed.data;
  if (km === previousKm) return { error: "Es el mismo kilometraje que ya tiene." };

  await prisma.$transaction(async (tx) => {
    await tx.inspectionKmCorrection.create({
      data: { inspectionId, km, reason, userId: user.id, userName: displayName(user) },
    });
    // El km actual del auto lo escribe la última entrega/devolución: si es
    // el de esta lectura, venía del error y se corrige con ella.
    if (inspection.vehicle.currentKm === previousKm) {
      await tx.vehicle.update({ where: { id: inspection.vehicleId }, data: { currentKm: km } });
    }
  });

  revalidatePath(`/vehicles/${inspection.vehicleId}`);
  revalidatePath(`/rentals/${inspection.rentalId}`);
  revalidatePath("/");
  revalidateTag("reports", "max");
  return {};
}
