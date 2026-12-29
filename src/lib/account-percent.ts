/**
 * Los dos % de una cuenta (Configuración → Medios de pago):
 * - `adjustmentPercent`: se aplica siempre al cargar un pago (recargo).
 * - `optionalDiscountPercent`: casilla que el empleado marca pago por pago.
 *
 * En una cuenta propia un descuento nunca es automático (v304, decisión del
 * dueño): un % negativo pasa a ser el descuento opcional. Si ya hay uno
 * opcional cargado, manda ese. En las ajenas (sin descuento opcional) el %
 * conserva el signo.
 *
 * Pura y sin directiva: la usan el editor y las acciones.
 */
export function splitAccountPercent(input: {
  ownership: string;
  isBitcoin: boolean;
  adjustmentPercent: number | null;
  optionalDiscountPercent: number | null;
}): { adjustmentPercent: number | null; optionalDiscountPercent: number | null } {
  const { adjustmentPercent, optionalDiscountPercent } = input;
  if (input.ownership !== "own" || input.isBitcoin) return { adjustmentPercent, optionalDiscountPercent: null };
  if (adjustmentPercent == null || adjustmentPercent >= 0) {
    return { adjustmentPercent, optionalDiscountPercent: optionalDiscountPercent || null };
  }
  return { adjustmentPercent: null, optionalDiscountPercent: optionalDiscountPercent || -adjustmentPercent };
}
