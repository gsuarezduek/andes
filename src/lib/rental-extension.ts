/**
 * Extensión de un alquiler (el cliente pide más días): con el auto entregado,
 * típico al momento de la devolución; o antes de entregarlo, cuando avisa al
 * retirar (v243). Lógica pura para calcular días extra, importe sugerido y el
 * contrato nuevo — compartida entre el formulario y la acción que persiste
 * (`extendRental`, `extension-actions.ts`).
 */
import { addToContractTotal, roundMoney, type ContractPricing } from "@/lib/contract";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Días extra entre la fecha de devolución pactada y la nueva fecha, redondeado
 * hacia arriba (un día empezado se cuenta entero, mismo criterio que "días" en
 * el resto del contrato). 0 si la nueva fecha no es posterior.
 */
export function extensionExtraDays(previousEndAt: Date, newEndAt: Date): number {
  const diff = newEndAt.getTime() - previousEndAt.getTime();
  return diff > 0 ? Math.ceil(diff / MS_PER_DAY) : 0;
}

/**
 * Cargo sugerido = tarifa diaria del contrato × días extra. `null` si falta
 * la tarifa — el empleado carga el importe a mano en ese caso.
 */
export function suggestedExtensionAmount(
  dailyRate: number | null | undefined,
  extraDays: number,
): number | null {
  if (dailyRate == null || !Number.isFinite(dailyRate) || extraDays <= 0) return null;
  return roundMoney(dailyRate * extraDays);
}

/**
 * Contrato con el cargo de la extensión sumado. La base es el total que se ve
 * en la reserva: el del contrato si hay; si no (reserva de la web todavía sin
 * entregar), el de la orden de VikRentCar, y con él la tarifa y los días de
 * la orden, para que la confirmación y la entrega sigan teniendo el detalle.
 * Los días del contrato no se tocan: la extensión se muestra aparte («+N
 * días»), igual que con el auto entregado. `null` si no hay ningún total.
 */
export function extendedContract(
  pricing: ContractPricing,
  booking: { total: number | null; pricePerDay: number | null; days: number | null },
  amount: number,
): ContractPricing | null {
  if (pricing.total != null) return addToContractTotal(pricing, amount);
  if (booking.total == null) return null;
  const base: ContractPricing = { ...pricing, total: booking.total };
  if (base.days == null && booking.days != null) base.days = booking.days;
  if (base.dailyRate == null && booking.pricePerDay != null) base.dailyRate = booking.pricePerDay;
  return addToContractTotal(base, amount);
}
