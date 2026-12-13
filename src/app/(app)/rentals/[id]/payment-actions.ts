"use server";

import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { paymentSchema } from "@/lib/payment-schema";
import { createRentalPayment } from "@/lib/rental-payment-create";

/**
 * Pago suelto cargado desde el detalle de la reserva (botón "Agregar pago"),
 * sin pasar por la entrega — típico caso: el cliente deja la seña antes de
 * retirar el auto. Se suma a `rental.pricing.payments` (misma lista que usan
 * la entrega y la devolución: si más tarde se hace la entrega, el asistente
 * ya lo ve reflejado en "Paga") y crea el cobro correspondiente en Caja,
 * vinculado a esta reserva. Misma lógica que Caja → +Ingreso con una reserva
 * vinculada (`createRentalPayment`, v212).
 */
export async function addRentalPayment(rentalId: string, input: unknown) {
  const user = await requireUser();
  const payment = paymentSchema.parse(input);
  await createRentalPayment(rentalId, payment, { actor: { id: user.id, name: displayName(user) } });
}
