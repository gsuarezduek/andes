import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { paymentsToCashMovements } from "@/lib/cash";
import { syncCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { BITCOIN_ACCOUNT_ERROR } from "@/lib/account-transfers";
import type { ContractPricing, RentalPayment } from "@/lib/contract";
import { isUsdPricing, stampUsdValue, withPaymentLines } from "@/lib/rental-currency";
import { pricingRateAt } from "@/lib/usd-pricing/fx-server";

/**
 * Pago de una reserva de auto cargado fuera de la entrega/devolución: la
 * línea en `rental.pricing.payments` (baja "Paga"/saldo) y su ingreso en Caja,
 * vinculado con `cashMovementId`. Una sola implementación para «Agregar pago»
 * de la reserva y para Caja → +Ingreso con una reserva de auto vinculada
 * (v212): misma comisión, facturación automática, descuento opcional (10% en
 * efectivo) y desverificación.
 */

/** Error de carga que se le muestra tal cual a quien cargó. */
export class RentalPaymentError extends Error {}

export async function createRentalPayment(
  rentalId: string,
  payment: RentalPayment,
  opts: {
    actor: { id: string; name: string };
    /** Detalle del ingreso en Caja; por defecto "Pago — {cliente}". */
    description?: string;
    /** Fecha del movimiento (v163) y cuándo se cargó de verdad, si es de otro día. */
    createdAt?: Date;
    recordedAt?: Date | null;
  },
): Promise<{ cashMovementId: string }> {
  if (payment.amount <= 0) throw new RentalPaymentError("El importe tiene que ser mayor a cero.");

  const rental = await prisma.rental.findUnique({ where: { id: rentalId } });
  if (!rental) throw new RentalPaymentError("El alquiler no existe.");
  if (rental.status !== "reserved" && rental.status !== "active" && rental.status !== "finished") {
    throw new RentalPaymentError("Solo se pueden cargar pagos en reservas pendientes de entrega, activas o finalizadas.");
  }

  // El descuento opcional sale de la cuenta, nunca en una garantía.
  if (payment.discountPercent) {
    const method = payment.methodId
      ? await prisma.paymentMethod.findUnique({ where: { id: payment.methodId }, select: { optionalDiscountPercent: true } })
      : null;
    if (payment.isGuarantee || Number(method?.optionalDiscountPercent ?? 0) !== payment.discountPercent) {
      throw new RentalPaymentError("Esta cuenta no tiene ese descuento.");
    }
  }

  const pricing = (rental.pricing ?? {}) as ContractPricing;
  // Reserva en dólares (v277): la línea guarda lo que salda en dólares, al
  // dólar de precios del día del pago.
  const usdRate = isUsdPricing(pricing) ? await pricingRateAt(opts.createdAt ?? new Date()) : null;
  if (isUsdPricing(pricing) && payment.usdAmount == null && usdRate == null) {
    throw new RentalPaymentError("La reserva está en dólares y no hay dólar de precios para pasar el pago.");
  }
  const description = opts.description ?? `Pago — ${rental.clientName}`;

  const cashMovementId = await prisma.$transaction(async (tx) => {
    // Se crea primero el movimiento para poder marcar la línea de pago con su
    // id (`cashMovementId`) — así, si más tarde se hace la entrega/devolución,
    // saveHandover/saveReturn saben que esta línea ya tiene su ingreso en Caja
    // y no vuelven a crear uno (evita contarla dos veces).
    const movement = await tx.cashMovement.create({
      data: {
        ...paymentsToCashMovements([payment], {
          rentalId,
          createdById: opts.actor.id,
          createdByName: opts.actor.name,
          description,
        })[0],
        ...(opts.createdAt ? { createdAt: opts.createdAt, recordedAt: opts.recordedAt ?? null } : {}),
      },
    });
    // Comisión automática del medio de pago, si la tiene (no aplica a garantías).
    await syncCommission(tx, movement.id, opts.actor);
    await syncAutoInvoice(tx, movement.id);
    let paymentWithRef: RentalPayment = { ...payment, cashMovementId: movement.id };
    if (isUsdPricing(pricing)) paymentWithRef = stampUsdValue(paymentWithRef, usdRate);
    const nextPricing = withPaymentLines(pricing, [...(pricing.payments ?? []), paymentWithRef]);
    await tx.rental.update({ where: { id: rentalId }, data: { pricing: nextPricing } });
    await autoUnverifyRental(tx, rentalId, "Se cargó un pago nuevo.");
    return movement.id;
  });

  revalidatePath(`/rentals/${rentalId}`);
  revalidatePath("/caja");
  revalidatePath("/caja/saldos/[id]", "page");
  return { cashMovementId };
}

/**
 * La línea de pago que arma el formulario de Caja, validada contra la cuenta
 * elegida: mismo medio, nombre real de la cuenta, aclaración si la pide, y
 * nunca una cuenta Bitcoin o inactiva.
 */
export async function resolveCajaRentalPayment(payment: RentalPayment, paymentMethodId: string): Promise<RentalPayment> {
  if (payment.methodId !== paymentMethodId) throw new RentalPaymentError("Medio de pago inválido");
  const method = await prisma.paymentMethod.findUnique({ where: { id: paymentMethodId } });
  if (!method || !method.active) throw new RentalPaymentError("Medio de pago inválido");
  if (method.isBitcoin) throw new RentalPaymentError(BITCOIN_ACCOUNT_ERROR);
  if (method.requiresNote && !payment.note?.trim()) {
    throw new RentalPaymentError("Este medio de pago requiere indicar a dónde fue.");
  }
  // El % de la línea es el de la cuenta (recargo) menos el descuento elegido.
  const expectedPercent = Number(method.adjustmentPercent ?? 0) - (payment.discountPercent ?? 0);
  if (Math.abs((payment.adjustmentPercent ?? 0) - expectedPercent) > 0.001) {
    throw new RentalPaymentError("El recargo de la cuenta cambió: volvé a cargar el formulario.");
  }
  if (payment.needsInvoice && (!payment.invoicingName || !payment.invoicingCuit)) {
    throw new RentalPaymentError("Para facturar hace falta el Nombre/Razón Social y el CUIT.");
  }
  return { ...payment, methodName: method.name, note: method.requiresNote ? payment.note!.trim() : undefined };
}
