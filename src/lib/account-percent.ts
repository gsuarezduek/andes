/**
 * ¿La cuenta puede ofrecer un descuento opcional? Las propias (v304) y las de
 * asociados (v306), nunca una Bitcoin. Proveedores y Varios no lo tienen.
 */
export function allowsOptionalDiscount(account: { ownership: string; isBitcoin: boolean }): boolean {
  // Bitcoin solo existe en cuentas propias: en una de asociado la marca no cuenta.
  return account.ownership === "associate" || (account.ownership === "own" && !account.isBitcoin);
}

/**
 * Los dos % de una cuenta (Configuración → Medios de pago):
 * - `adjustmentPercent`: se aplica siempre al cargar un pago (recargo).
 * - `optionalDiscountPercent`: casilla que el empleado marca pago por pago.
 *
 * En una cuenta propia o de un asociado un descuento nunca es automático
 * (v304 y v306, decisión del dueño): un % negativo pasa a ser el descuento
 * opcional. Si ya hay uno opcional cargado, manda ese. En las demás (sin
 * descuento opcional) el % conserva el signo.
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
  if (!allowsOptionalDiscount(input)) return { adjustmentPercent, optionalDiscountPercent: null };
  if (adjustmentPercent == null || adjustmentPercent >= 0) {
    return { adjustmentPercent, optionalDiscountPercent: optionalDiscountPercent || null };
  }
  return { adjustmentPercent: null, optionalDiscountPercent: optionalDiscountPercent || -adjustmentPercent };
}
