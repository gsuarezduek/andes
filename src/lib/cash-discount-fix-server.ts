import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ContractPricing } from "@/lib/contract";
import { pricingCurrency, withPaymentLines } from "@/lib/rental-currency";
import { computeRentalPayments } from "@/lib/rental-payments";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { UNPAID_ALERT_SINCE } from "@/lib/cash";
import { vehicleDisplayName } from "@/lib/vehicle-ui";
import {
  applyCashDiscountPlan,
  cashDiscountUsdOption,
  cashDiscountDescriptionSuffix,
  planCashDiscountFix,
  undoCashDiscountLine,
  type CashDiscountAccount,
  type CashDiscountPlan,
} from "@/lib/cash-discount-fix";
import type { Currency } from "@/lib/currency";

type Tx = Prisma.TransactionClient;
type Actor = { id: string; name: string };

/** Estados donde se cargan pagos (mismo criterio que "Agregar pago"). */
const PAYABLE_STATUSES = ["reserved", "active", "finished"] as const;

/** Cambia el detalle del movimiento de Caja de la línea y lo deja en el historial de ediciones. */
async function setMovementDescription(tx: Tx, movementId: string | undefined, next: (current: string) => string, actor: Actor) {
  if (!movementId) return;
  const movement = await tx.cashMovement.findUnique({ where: { id: movementId }, select: { description: true, deletedAt: true } });
  if (!movement || movement.deletedAt) return;
  const description = next(movement.description);
  if (description === movement.description) return;
  await tx.cashMovement.update({ where: { id: movementId }, data: { description } });
  await tx.cashMovementEdit.create({
    data: {
      cashMovementId: movementId,
      action: "updated",
      changes: [{ field: "Detalle", from: movement.description, to: description }],
      editedById: actor.id,
      editedByName: actor.name,
    },
  });
}

/**
 * Aplica el descuento en efectivo a un pago ya cargado de la reserva (ver
 * `planCashDiscountFix`). Lo cobrado (`adjustedAmount`, el importe en Caja)
 * no cambia: solo la base que cancela el saldo. Solo si deja la reserva sin
 * saldo: un descuento que la baja en parte no explica el saldo, y ofrecerlo en
 * cualquier reserva con un pago en efectivo y deuda real confundiría.
 */
export async function applyCashDiscountToRental(
  tx: Tx,
  rentalId: string,
  account: CashDiscountAccount,
  actor: Actor,
): Promise<{ plan: CashDiscountPlan } | { error: string }> {
  const rental = await tx.rental.findUnique({
    where: { id: rentalId },
    select: { status: true, pricing: true, bookingTotal: true, bookingPaid: true },
  });
  if (!rental) return { error: "La reserva no existe." };
  if (!(PAYABLE_STATUSES as readonly string[]).includes(rental.status)) {
    return { error: "Solo en reservas pendientes de entrega, activas o finalizadas." };
  }
  const pricing = (rental.pricing ?? {}) as ContractPricing;
  if (pricing.writeOff) return { error: "La reserva tiene el saldo condonado: deshacé la condonación primero." };
  // Reserva en dólares (v279): el saldo es en US$ y la línea vale al dólar de su día.
  const res = planCashDiscountFix(pricing.payments ?? [], computeRentalPayments(rental).balance, account, cashDiscountUsdOption(pricing));
  if ("error" in res) return res;
  if (!res.plan.closesBalance) return { error: "El descuento no cierra el saldo de esta reserva." };

  const line = pricing.payments![res.plan.index];
  const payments = applyCashDiscountPlan(pricing.payments!, res.plan, account.percent, { name: actor.name, at: new Date() });
  await tx.rental.update({ where: { id: rentalId }, data: { pricing: withPaymentLines(pricing, payments) } });
  const suffix = cashDiscountDescriptionSuffix(account.percent);
  await setMovementDescription(tx, line.cashMovementId, (d) => (d.endsWith(suffix) ? d : d + suffix), actor);
  await autoUnverifyRental(tx, rentalId, `Se aplicó el ${account.percent}% de descuento en efectivo a un pago ya cargado.`);
  return res;
}

/** Deshace un descuento aplicado después (la línea `index` de `pricing.payments`). */
export async function undoCashDiscountOnRental(tx: Tx, rentalId: string, index: number, actor: Actor): Promise<{ error?: string }> {
  const rental = await tx.rental.findUnique({ where: { id: rentalId }, select: { pricing: true } });
  if (!rental) return { error: "La reserva no existe." };
  const pricing = (rental.pricing ?? {}) as ContractPricing;
  const line = pricing.payments?.[index];
  if (!line?.discountAppliedLater) return { error: "Ese pago no tiene un descuento aplicado después." };

  const payments = pricing.payments!.map((p, i) => (i === index ? undoCashDiscountLine(p) : p));
  await tx.rental.update({ where: { id: rentalId }, data: { pricing: withPaymentLines(pricing, payments) } });
  const suffix = cashDiscountDescriptionSuffix(line.discountPercent ?? 0);
  await setMovementDescription(tx, line.cashMovementId, (d) => (d.endsWith(suffix) ? d.slice(0, -suffix.length) : d), actor);
  await autoUnverifyRental(tx, rentalId, "Se deshizo el descuento en efectivo de un pago.");
  return {};
}

export type MissedCashDiscountRental = {
  id: string;
  clientName: string;
  bookingId: string | null;
  vehicleLabel: string;
  status: "reserved" | "active" | "finished";
  startAt: Date;
  endAt: Date;
  total: number | null;
  /** Moneda del total y del saldo (v279). */
  currency: Currency;
  plan: CashDiscountPlan;
};

/**
 * Reservas cuyo saldo pendiente es el descuento en efectivo que no se marcó:
 * aplicarlo a uno de sus pagos en efectivo las deja en $0. Mismo corte de
 * fecha que la alerta de impagos (`UNPAID_ALERT_SINCE`).
 */
export async function findMissedCashDiscountRentals(account: CashDiscountAccount): Promise<MissedCashDiscountRental[]> {
  const rentals = await prisma.rental.findMany({
    where: { status: { in: [...PAYABLE_STATUSES] }, endAt: { gte: UNPAID_ALERT_SINCE } },
    orderBy: { endAt: "desc" },
    select: {
      id: true,
      clientName: true,
      wpBookingId: true,
      status: true,
      startAt: true,
      endAt: true,
      pricing: true,
      bookingTotal: true,
      bookingPaid: true,
      vehicle: { select: { plate: true, name: true, brand: true, model: true } },
    },
  });

  const result: MissedCashDiscountRental[] = [];
  for (const r of rentals) {
    const pricing = (r.pricing ?? {}) as ContractPricing;
    if (!pricing.payments?.length || pricing.writeOff) continue;
    const payments = computeRentalPayments(r);
    const res = planCashDiscountFix(pricing.payments, payments.balance, account, cashDiscountUsdOption(pricing));
    if ("error" in res || !res.plan.closesBalance) continue;
    result.push({
      id: r.id,
      clientName: r.clientName,
      bookingId: r.wpBookingId != null ? String(r.wpBookingId) : null,
      vehicleLabel: r.vehicle ? vehicleDisplayName(r.vehicle) : "sin unidad",
      status: r.status as MissedCashDiscountRental["status"],
      startAt: r.startAt,
      endAt: r.endAt,
      total: payments.totalRef,
      currency: pricingCurrency(pricing),
      plan: res.plan,
    });
  }
  return result;
}
