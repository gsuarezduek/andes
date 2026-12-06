import "server-only";
import { prisma } from "@/lib/prisma";
import { DEFAULT_LONG_RENTAL_TIERS, parseLongRentalTiers, type LongRentalTier } from "@/lib/long-rental-discount";

/** Tramos de descuento por alquiler largo guardados en Configuración → Condiciones. */
export async function getLongRentalTiers(): Promise<LongRentalTier[]> {
  const row = await prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { longRentalTiers: true } });
  return row ? parseLongRentalTiers(row.longRentalTiers) : DEFAULT_LONG_RENTAL_TIERS;
}
