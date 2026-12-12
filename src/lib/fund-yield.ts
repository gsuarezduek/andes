import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma, type PaymentMethod } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Currency } from "@/lib/currency";
import { resolveMovementDate } from "@/lib/cash-movement-date";

/**
 * Alta y baja de un rendimiento de fondos de inversión (`FundMovement` `yield`,
 * v159). Una sola implementación para la pantalla de Caja («Cargar saldo
 * real», `recordFundYield`; «Cargar rendimiento» en cuentas que rinden sobre
 * el saldo, `recordBalanceYield`, v191) y los agentes (`create_fund_yield`, v190).
 *
 * Un rendimiento no es un `CashMovement`: suma (o resta) al saldo de la cuenta
 * y entra en el Neto de Reportes como rendimiento (ver `getAdjustmentEvents`),
 * fuera de Ingresos/Egresos, y **nunca** genera comisión automática ni
 * facturación.
 */

/** Error de carga que se le muestra tal cual a quien cargó. */
export class FundYieldError extends Error {}

const NO_FUNDS = "Esta cuenta no tiene fondos de inversión ni rinde sobre el saldo.";

/**
 * La cuenta donde se carga un rendimiento: propia y con fondos habilitados o
 * que rinde sobre el saldo (`yieldsOnBalance`, v191: ej. Mercado Pago).
 * Una "Solo Finanzas" solo con acceso de Finanzas. `strict` (agentes):
 * además, ni inactivas ni Bitcoin, y una "Solo Finanzas" que no ve se trata
 * como inexistente.
 */
export async function getYieldAccount(
  accountId: string,
  access: { canSeeFinanceOnly: boolean; strict?: boolean },
): Promise<PaymentMethod> {
  const account = await prisma.paymentMethod.findUnique({ where: { id: accountId } });
  const hidden = account?.financeOnly && !access.canSeeFinanceOnly;
  if (access.strict && (!account || hidden || !account.active || account.isBitcoin)) {
    throw new FundYieldError("La cuenta no existe o no está disponible.");
  }
  if (!account || account.ownership !== "own" || !(account.hasInvestmentFunds || account.yieldsOnBalance)) {
    throw new FundYieldError(NO_FUNDS);
  }
  if (hidden) throw new FundYieldError("No tenés acceso a esta cuenta.");
  return account;
}

export type CreateFundYieldInput = {
  paymentMethodId: string;
  /** Con signo: negativo = pérdida del fondo. Nunca cero. */
  amount: number;
  currency: Currency;
  note?: string | null;
  /** Solo «Cargar saldo real»: el saldo real que se informó. */
  reportedBalance?: number | null;
  /** "YYYY-MM-DD" (agentes); vacío = ahora. Mismas reglas que un movimiento de Caja (v163). */
  dateKey?: string;
};

export type FundYieldCreator = {
  name: string;
  /** Cargado por un agente: el token y la clave que evita duplicar al reintentar. */
  apiToken?: { id: string; name: string; requestKey: string };
};

export type CreateFundYieldResult = { id: string; duplicate: boolean };

async function findByRequestKey(tokenId: string, requestKey: string): Promise<string | null> {
  const found = await prisma.fundMovement.findUnique({
    where: { apiTokenId_apiRequestKey: { apiTokenId: tokenId, apiRequestKey: requestKey } },
    select: { id: true },
  });
  return found?.id ?? null;
}

/** Guarda el rendimiento (la cuenta ya validada con `getYieldAccount`). */
export async function createFundYield(input: CreateFundYieldInput, creator: FundYieldCreator): Promise<CreateFundYieldResult> {
  const token = creator.apiToken;
  if (token) {
    const existing = await findByRequestKey(token.id, token.requestKey);
    if (existing) return { id: existing, duplicate: true };
  }
  const amount = Math.round(input.amount * 100) / 100;
  if (!Number.isFinite(amount) || amount === 0) throw new FundYieldError("El rendimiento no puede ser cero.");
  const date = resolveMovementDate(input.dateKey);
  if (!date.ok) throw new FundYieldError(date.error);

  let id: string;
  try {
    ({ id } = await prisma.fundMovement.create({
      data: {
        paymentMethodId: input.paymentMethodId,
        type: "yield",
        amount,
        currency: input.currency,
        reportedBalance: input.reportedBalance ?? null,
        note: input.note || null,
        createdByName: creator.name,
        createdAt: date.createdAt,
        recordedAt: date.backdated ? new Date() : null,
        apiTokenId: token?.id ?? null,
        apiTokenName: token?.name ?? null,
        apiRequestKey: token?.requestKey ?? null,
      },
      select: { id: true },
    }));
  } catch (e) {
    // Dos pedidos simultáneos con la misma clave: el segundo choca con el índice único.
    if (token && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const existing = await findByRequestKey(token.id, token.requestKey);
      if (existing) return { id: existing, duplicate: true };
    }
    throw e;
  }
  revalidateFundYield();
  return { id, duplicate: false };
}

/** Soft delete con motivo (no se edita: se elimina y se vuelve a cargar). */
export async function deleteFundMovementRecord(id: string, note: string, deletedByName: string): Promise<void> {
  const existing = await prisma.fundMovement.update({
    where: { id },
    data: { deletedAt: new Date(), deletedByName, deleteNote: note },
    select: { type: true },
  });
  if (existing.type === "yield") revalidateFundYield();
  else revalidatePath("/caja/saldos/[id]", "page");
}

/** Un rendimiento cambia saldos y el Neto de Reportes (cacheado). */
export function revalidateFundYield() {
  revalidatePath("/caja");
  revalidatePath("/caja/saldos/[id]", "page");
  revalidateTag("reports", "max");
}
