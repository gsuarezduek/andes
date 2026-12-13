import type { Prisma } from "@prisma/client";

/**
 * Cuenta para el formulario de Caja (+Ingreso/+Egreso): los `Decimal` del %
 * pasan a número (no viajan a un componente cliente). El % y el descuento
 * opcional solo se usan en un ingreso con una reserva de auto vinculada,
 * que se carga como pago de la reserva (v212).
 */
export function toCashFormMethod<
  T extends { adjustmentPercent: Prisma.Decimal | null; optionalDiscountPercent: Prisma.Decimal | null },
>(m: T): Omit<T, "adjustmentPercent" | "optionalDiscountPercent"> & { adjustmentPercent?: number; optionalDiscountPercent?: number } {
  const { adjustmentPercent, optionalDiscountPercent, ...rest } = m;
  return {
    ...rest,
    adjustmentPercent: adjustmentPercent ? Number(adjustmentPercent) : undefined,
    optionalDiscountPercent: optionalDiscountPercent ? Number(optionalDiscountPercent) : undefined,
  };
}
