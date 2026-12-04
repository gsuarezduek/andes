import type { CashMovementType } from "@prisma/client";
import { sumByCurrency, type Currency, type CurrencyTotals } from "@/lib/currency";

type GroupableMovement = {
  type: CashMovementType;
  amount: number;
  currency: Currency;
  isGuarantee: boolean;
  guaranteeSourceId: string | null;
  guaranteeResolvedAt: Date | null;
};

export type RentalMovementGroups<T> = {
  /** Lo que el cliente pagó por el alquiler. */
  rental: T[];
  rentalTotal: CurrencyTotals;
  /** La garantía y lo que salió de resolverla (devolución / parte cobrada). */
  guarantee: T[];
  /** Garantías tomadas y todavía sin devolver ni cobrar. */
  guaranteeHeld: CurrencyTotals;
  /** Egresos y otros movimientos vinculados a la reserva: no son pagos del cliente. */
  other: T[];
};

/**
 * Separa los movimientos de Caja de una reserva en pagos del alquiler,
 * garantía y el resto. Lo que la empresa se quedó de una garantía es un
 * ingreso real en Caja (`isGuarantee: false`), pero no paga el alquiler: se
 * reconoce por `guaranteeSourceId` y va con la garantía.
 */
export function groupRentalMovements<T extends GroupableMovement>(movements: T[]): RentalMovementGroups<T> {
  const guarantee = movements.filter((m) => guaranteeStage(m) != null);
  const rest = movements.filter((m) => guaranteeStage(m) == null);
  const rental = rest.filter((m) => m.type === "income");
  return {
    rental,
    rentalTotal: sumByCurrency(rental),
    guarantee,
    guaranteeHeld: sumByCurrency(guarantee.filter((m) => guaranteeStage(m) === "taken" && !m.guaranteeResolvedAt)),
    other: rest.filter((m) => m.type !== "income"),
  };
}

export type GuaranteeStage = "taken" | "returned" | "charged";

/** Qué parte de la vida de una garantía es este movimiento; null si no es de una garantía. */
export function guaranteeStage(
  m: Pick<GroupableMovement, "type" | "isGuarantee" | "guaranteeSourceId">,
): GuaranteeStage | null {
  if (m.isGuarantee) return m.type === "income" ? "taken" : "returned";
  return m.guaranteeSourceId != null ? "charged" : null;
}
