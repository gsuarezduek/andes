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

type SummarizableMovement = GroupableMovement & {
  id: string;
  paymentMethodName: string;
  createdAt: Date;
  guaranteeReturnedAmount?: number | null;
  guaranteeChargedAmount?: number | null;
};

/** En poder de la empresa · devuelta entera · devuelta en parte · cobrada entera. */
export type GuaranteeStatus = "held" | "returned" | "partial" | "charged";

export type RentalGuaranteeView = {
  id: string;
  amount: number;
  currency: Currency;
  /** Cuenta donde entró. */
  accountName: string;
  takenAt: Date;
  status: GuaranteeStatus;
  resolvedAt: Date | null;
  returnedAmount: number;
  chargedAmount: number;
  /** Cuenta(s) desde donde se devolvió, si se devolvió algo. */
  returnedFrom: string | null;
};

/**
 * Una vista por garantía tomada en la reserva: dónde entró y si ya se
 * devolvió o cobró. Lo devuelto/cobrado sale del resumen guardado al
 * resolverla (`guaranteeReturnedAmount`/`guaranteeChargedAmount`, que v126
 * mantiene al corregir) y, si falta, de los movimientos que generó.
 */
export function rentalGuaranteeViews(movements: SummarizableMovement[]): RentalGuaranteeView[] {
  return movements
    .filter((m) => guaranteeStage(m) === "taken")
    .map((g) => {
      const derived = movements.filter((m) => m.guaranteeSourceId === g.id);
      const returnedRows = derived.filter((m) => guaranteeStage(m) === "returned");
      const chargedRows = derived.filter((m) => guaranteeStage(m) === "charged");
      const sum = (rows: SummarizableMovement[]) => rows.reduce((s, m) => s + m.amount, 0);
      const returnedAmount = g.guaranteeReturnedAmount ?? sum(returnedRows);
      const chargedAmount = g.guaranteeChargedAmount ?? sum(chargedRows);
      const status: GuaranteeStatus = !g.guaranteeResolvedAt
        ? "held"
        : chargedAmount <= 0
          ? "returned"
          : returnedAmount <= 0
            ? "charged"
            : "partial";
      const accounts = [...new Set(returnedRows.map((m) => m.paymentMethodName))];
      return {
        id: g.id,
        amount: g.amount,
        currency: g.currency,
        accountName: g.paymentMethodName,
        takenAt: g.createdAt,
        status,
        resolvedAt: g.guaranteeResolvedAt,
        returnedAmount,
        chargedAmount,
        returnedFrom: accounts.length > 0 ? accounts.join(", ") : null,
      };
    });
}

export const GUARANTEE_STATUS_LABELS: Record<GuaranteeStatus, string> = {
  held: "Sin devolver",
  returned: "Devuelta",
  partial: "Devuelta en parte",
  charged: "Cobrada, no se devolvió",
};

/** Garantía anotada en la entrega (importe y forma) sin movimiento en Caja. */
export type AgreedGuarantee = { amount: number | null; form: string | null };

/**
 * La sección «Garantía» de la entrega guarda el importe (`deductible`) y la
 * forma (texto libre), pero no crea nada en Caja: eso solo pasa con una línea
 * de pago marcada «Es una garantía». Solo se muestra después de la entrega y
 * si no hay ninguna garantía cargada en Caja.
 */
export function agreedGuarantee(
  pricing: { deductible?: number; guaranteeForm?: string } | null,
  delivered: boolean,
  hasGuaranteeMovement: boolean,
): AgreedGuarantee | null {
  if (!pricing || !delivered || hasGuaranteeMovement) return null;
  const amount = typeof pricing.deductible === "number" && pricing.deductible > 0 ? pricing.deductible : null;
  const form = pricing.guaranteeForm?.trim() || null;
  return amount != null || form != null ? { amount, form } : null;
}
