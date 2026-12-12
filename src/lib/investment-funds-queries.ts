import "server-only";
import { prisma } from "@/lib/prisma";
import type { Currency } from "@/lib/currency";
import type { FundMovementKind } from "@/lib/investment-funds";

export type FundMovementRow = {
  id: string;
  type: FundMovementKind;
  /** Con signo en un rendimiento (negativo = pérdida del fondo). */
  amount: number;
  /** Solo en un rendimiento: el saldo real del fondo que se informó. */
  reportedBalance: number | null;
  currency: Currency;
  note: string | null;
  createdByName: string;
  /** Nombre del token si lo cargó un agente (v190). */
  apiTokenName: string | null;
  createdAt: Date;
};

/**
 * Movimientos de fondos vigentes (sin eliminar) de una cuenta propia, más
 * reciente primero — para el bloque "Fondos de inversión" de
 * `/caja/saldos/[id]` (ver `PaymentMethod.hasInvestmentFunds`) y, los
 * rendimientos, para el historial mensual de la cuenta.
 */
export async function getFundMovements(paymentMethodId: string): Promise<FundMovementRow[]> {
  const rows = await prisma.fundMovement.findMany({
    where: { paymentMethodId, deletedAt: null },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    amount: Number(r.amount),
    reportedBalance: r.reportedBalance == null ? null : Number(r.reportedBalance),
    currency: r.currency,
    note: r.note,
    createdByName: r.createdByName,
    apiTokenName: r.apiTokenName,
    createdAt: r.createdAt,
  }));
}
