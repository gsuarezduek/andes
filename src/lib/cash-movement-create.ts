import "server-only";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { syncCommission, syncExpenseCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { BITCOIN_ACCOUNT_ERROR } from "@/lib/account-transfers";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { autoUnverifyRoomBooking } from "@/lib/room-booking-verification-server";
import { resolveMovementDate } from "@/lib/cash-movement-date";

/**
 * Alta de un ingreso o egreso de Caja. Una sola implementación para el
 * formulario de Caja (`createCashMovement`) y la herramienta de los agentes
 * (`create_cash_movement`, v167): mismas validaciones, comisión automática,
 * facturación automática y desverificación de la reserva vinculada.
 */

/** Error de carga que se le muestra tal cual a quien cargó (no es una falla del servidor). */
export class MovementCreateError extends Error {}

export type CreateMovementInput = {
  type: "income" | "expense";
  description: string;
  amount: number;
  currency: "ars" | "usd";
  /** En un egreso, el Origen. */
  paymentMethodId: string;
  paymentMethodNote?: string;
  /** Solo egreso: Destino, una cuenta ajena. */
  recipientPaymentMethodId?: string;
  recipientPaymentMethodNote?: string;
  /** Solo egreso: se ignora en un ingreso. */
  categoryId?: string;
  rentalId?: string;
  roomBookingId?: string;
  isGuarantee: boolean;
  needsInvoice: boolean;
  invoicingName?: string;
  invoicingCuit?: string;
  /** "YYYY-MM-DD" (v163); vacío = hoy. */
  dateKey?: string;
  /** Solo egreso (v184): «Sin comisión automática». Se ignora en un ingreso. */
  skipCommission?: boolean;
};

export type MovementCreator = {
  id: string;
  name: string;
  /**
   * Cargado por un agente (v167): qué token, y la clave opcional que hace que
   * reintentar el mismo pedido devuelva el movimiento ya cargado.
   */
  apiToken?: { id: string; name: string; requestKey?: string };
  /**
   * Cuentas que quien carga no puede usar (las "Solo Finanzas" que no ve, y las
   * inactivas). El formulario ya no las ofrece; el agente sí podría mandarlas.
   */
  strictAccounts?: { hiddenAccountIds: string[] };
};

export type CreateMovementResult = { id: string; duplicate: boolean };

async function findByRequestKey(tokenId: string, requestKey: string): Promise<string | null> {
  const found = await prisma.cashMovement.findUnique({
    where: { apiTokenId_apiRequestKey: { apiTokenId: tokenId, apiRequestKey: requestKey } },
    select: { id: true },
  });
  return found?.id ?? null;
}

function assertAccountUsable(
  account: { id: string; active: boolean },
  strict: MovementCreator["strictAccounts"],
  what: string,
): void {
  if (!strict) return;
  if (!account.active || strict.hiddenAccountIds.includes(account.id)) {
    throw new MovementCreateError(`${what} no existe o no está disponible.`);
  }
}

export async function createMovement(input: CreateMovementInput, creator: MovementCreator): Promise<CreateMovementResult> {
  const { type, description, rentalId, roomBookingId } = input;
  const requestKey = creator.apiToken?.requestKey;
  if (creator.apiToken && requestKey) {
    const existing = await findByRequestKey(creator.apiToken.id, requestKey);
    if (existing) return { id: existing, duplicate: true };
  }

  // El picker (`RentalPicker`) nunca manda los dos a la vez, pero se valida
  // igual por si llegan a mano.
  if (rentalId && roomBookingId) {
    throw new MovementCreateError("Un movimiento no puede estar vinculado a un alquiler y a una habitación a la vez.");
  }
  // Garantía/depósito: se devuelve, no es un cobro/pago real (ver
  // `isGuarantee` en el schema). Nunca editable después.
  const isGuarantee = input.isGuarantee;
  // Facturar solo tiene sentido en un ingreso. Nombre/CUIT no se editan después.
  const needsInvoice = type === "income" && input.needsInvoice;
  if (needsInvoice && (!input.invoicingName || !input.invoicingCuit)) {
    throw new MovementCreateError("Para facturar hace falta el Nombre/Razón Social y el CUIT.");
  }

  // Fecha del movimiento (v163): vacío u hoy = ahora; un día anterior se
  // guarda en `createdAt` y `recordedAt` deja constancia de cuándo se cargó.
  const date = resolveMovementDate(input.dateKey);
  if (!date.ok) throw new MovementCreateError(date.error);

  const method = await prisma.paymentMethod.findUnique({ where: { id: input.paymentMethodId } });
  if (!method) throw new MovementCreateError("Medio de pago inválido");
  assertAccountUsable(method, creator.strictAccounts, "El medio de pago");
  if (method.isBitcoin) throw new MovementCreateError(BITCOIN_ACCOUNT_ERROR);
  if (method.requiresNote && !input.paymentMethodNote) {
    throw new MovementCreateError("Este medio de pago requiere indicar a dónde fue.");
  }

  let recipient: { id: string; name: string; requiresNote: boolean } | null = null;
  if (type === "expense" && input.recipientPaymentMethodId) {
    const found = await prisma.paymentMethod.findUnique({ where: { id: input.recipientPaymentMethodId } });
    if (!found) throw new MovementCreateError("Destino inválido");
    assertAccountUsable(found, creator.strictAccounts, "El destino");
    if (found.ownership === "own") throw new MovementCreateError("El destino de un egreso tiene que ser una cuenta ajena.");
    if (found.requiresNote && !input.recipientPaymentMethodNote) {
      throw new MovementCreateError("Este destino requiere indicar a dónde fue.");
    }
    recipient = found;
  }

  // La categoría solo aplica a un egreso: se ignora si llega en un ingreso.
  let category: { id: string; name: string } | null = null;
  if (type === "expense" && input.categoryId) {
    category = await prisma.cashMovementCategory.findUnique({
      where: { id: input.categoryId },
      select: { id: true, name: true },
    });
    if (!category) throw new MovementCreateError("Categoría inválida");
  }

  if (rentalId && !(await prisma.rental.findUnique({ where: { id: rentalId }, select: { id: true } }))) {
    throw new MovementCreateError("La reserva no existe.");
  }

  let roomBooking: { id: string; roomId: string } | null = null;
  if (roomBookingId) {
    roomBooking = await prisma.roomBooking.findUnique({ where: { id: roomBookingId }, select: { id: true, roomId: true } });
    if (!roomBooking) throw new MovementCreateError("La reserva de habitación no existe.");
  }

  // «Sin comisión automática» (v184): solo en un egreso; los ingresos siguen
  // igual. Se guarda para que una edición posterior tampoco la genere.
  const skipCommission = type === "expense" && input.skipCommission === true;

  const actor = { id: creator.id, name: creator.name };
  let createdId: string;
  try {
    createdId = await prisma.$transaction(async (tx) => {
      const created = await tx.cashMovement.create({
        data: {
          type,
          description,
          amount: input.amount,
          currency: input.currency,
          paymentMethodId: method.id,
          paymentMethodName: method.name,
          paymentMethodNote: method.requiresNote ? input.paymentMethodNote : null,
          recipientPaymentMethodId: recipient?.id ?? null,
          recipientPaymentMethodName: recipient?.name ?? null,
          recipientPaymentMethodNote: recipient?.requiresNote ? input.recipientPaymentMethodNote : null,
          categoryId: category?.id ?? null,
          categoryName: category?.name ?? null,
          rentalId: rentalId || null,
          roomBookingId: roomBooking?.id ?? null,
          isGuarantee,
          skipCommission,
          needsInvoice,
          invoicingName: needsInvoice ? input.invoicingName! : null,
          invoicingCuit: needsInvoice ? input.invoicingCuit! : null,
          createdById: creator.id,
          createdByName: creator.name,
          createdAt: date.createdAt,
          recordedAt: date.backdated ? new Date() : null,
          apiTokenId: creator.apiToken?.id ?? null,
          apiTokenName: creator.apiToken?.name ?? null,
          apiRequestKey: creator.apiToken ? (requestKey ?? null) : null,
        },
      });
      // Comisión automática del medio de pago (no aplica a garantías; cada
      // función resuelve sola si el medio tiene algo configurado y si el
      // egreso la excluye, v184). Atómica con
      // el movimiento. Cubre Movimientos +Ingreso/+Egreso, "+ Pago" a un
      // Proveedor, un egreso cargado a un Asociado y los agentes.
      if (!isGuarantee) {
        if (type === "income") await syncCommission(tx, created.id, actor);
        else await syncExpenseCommission(tx, created.id, actor);
      }
      // Cuenta que factura sola (Mercado Pago, tarjetas, …) → va a Facturación.
      await syncAutoInvoice(tx, created.id);
      if (rentalId) await autoUnverifyRental(tx, rentalId, `Se cargó un movimiento de Caja (${description}).`);
      if (roomBooking) await autoUnverifyRoomBooking(tx, roomBooking.id, `Se cargó un movimiento de Caja (${description}).`);
      return created.id;
    });
  } catch (e) {
    // Dos pedidos simultáneos con la misma clave: el segundo choca con el índice único.
    if (creator.apiToken && requestKey && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const existing = await findByRequestKey(creator.apiToken.id, requestKey);
      if (existing) return { id: existing, duplicate: true };
    }
    throw e;
  }

  revalidatePath("/caja");
  revalidatePath("/caja/saldos/[id]", "page");
  if (roomBooking) {
    revalidatePath(`/rooms/${roomBooking.roomId}/bookings/${roomBooking.id}`);
    revalidatePath("/calendar");
  }
  return { id: createdId, duplicate: false };
}
