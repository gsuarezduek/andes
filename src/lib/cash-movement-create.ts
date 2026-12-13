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
import {
  installmentDescription,
  resolveDebitDate,
  validateCheckInstallments,
  type CheckInstallmentInput,
} from "@/lib/deferred-check";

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
  /**
   * Pagado con cheque diferido (v205), solo egreso de una cuenta propia.
   * `dateKey` pasa a ser la fecha de emisión; `debitDateKey` ("YYYY-MM-DD"),
   * la de cobro estimada (obligatoria, puede ser futura).
   */
  check?: { number?: string; debitDateKey: string };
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

/** Un alta ya validada, lista para escribir dentro de una transacción. */
type PreparedMovement = {
  data: Prisma.CashMovementUncheckedCreateInput;
  type: "income" | "expense";
  description: string;
  isGuarantee: boolean;
  rentalId: string | undefined;
  roomBooking: { id: string; roomId: string } | null;
};

/** Todas las validaciones del alta, sin escribir nada. */
async function prepareMovement(input: CreateMovementInput, creator: MovementCreator): Promise<PreparedMovement> {
  const { type, description, rentalId, roomBookingId } = input;
  const requestKey = creator.apiToken?.requestKey;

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

  // Cheque diferido (v205): la fecha de arriba es la emisión; el saldo de la
  // cuenta usa la de cobro.
  let debitDate: Date | null = null;
  if (input.check) {
    if (type !== "expense") throw new MovementCreateError("Solo un egreso se paga con cheque.");
    if (input.isGuarantee) throw new MovementCreateError("Una garantía no se paga con cheque.");
    const resolved = resolveDebitDate(input.check.debitDateKey, date.createdAt);
    if (!resolved.ok) throw new MovementCreateError(resolved.error);
    debitDate = resolved.debitDate;
  }

  const method = await prisma.paymentMethod.findUnique({ where: { id: input.paymentMethodId } });
  if (!method) throw new MovementCreateError("Medio de pago inválido");
  assertAccountUsable(method, creator.strictAccounts, "El medio de pago");
  if (method.isBitcoin) throw new MovementCreateError(BITCOIN_ACCOUNT_ERROR);
  if (method.requiresNote && !input.paymentMethodNote) {
    throw new MovementCreateError("Este medio de pago requiere indicar a dónde fue.");
  }
  if (input.check && method.ownership !== "own") {
    throw new MovementCreateError("Un cheque sale de una cuenta propia (la del banco que lo debita).");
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

  return {
    type,
    description,
    isGuarantee,
    rentalId,
    roomBooking,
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
      isCheck: input.check != null,
      checkNumber: input.check?.number?.trim() || null,
      debitDate,
    },
  };
}

/** Escribe un alta preparada con su comisión, facturación y desverificación. */
async function persistMovement(tx: Prisma.TransactionClient, p: PreparedMovement, creator: MovementCreator): Promise<string> {
  const { type, description, isGuarantee, rentalId, roomBooking } = p;
  const actor = { id: creator.id, name: creator.name };
  const created = await tx.cashMovement.create({ data: p.data });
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
}

function revalidateMovement(roomBooking: PreparedMovement["roomBooking"]) {
  revalidatePath("/caja");
  revalidatePath("/caja/saldos/[id]", "page");
  revalidatePath("/caja/cheques");
  if (roomBooking) {
    revalidatePath(`/rooms/${roomBooking.roomId}/bookings/${roomBooking.id}`);
    revalidatePath("/calendar");
  }
}

export async function createMovement(input: CreateMovementInput, creator: MovementCreator): Promise<CreateMovementResult> {
  const requestKey = creator.apiToken?.requestKey;
  if (creator.apiToken && requestKey) {
    const existing = await findByRequestKey(creator.apiToken.id, requestKey);
    if (existing) return { id: existing, duplicate: true };
  }
  const prepared = await prepareMovement(input, creator);
  let createdId: string;
  try {
    createdId = await prisma.$transaction((tx) => persistMovement(tx, prepared, creator));
  } catch (e) {
    // Dos pedidos simultáneos con la misma clave: el segundo choca con el índice único.
    if (creator.apiToken && requestKey && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const existing = await findByRequestKey(creator.apiToken.id, requestKey);
      if (existing) return { id: existing, duplicate: true };
    }
    throw e;
  }
  revalidateMovement(prepared.roomBooking);
  return { id: createdId, duplicate: false };
}

/**
 * «Varios cheques» (v205, ej. las 7 cuotas de un seguro): un egreso por
 * cheque, con su número, monto y fecha de cobro, y el resto de los datos
 * (detalle, cuenta, destino, categoría, emisión) compartidos. El detalle de
 * cada uno lleva "(cuota i/N)". Se cargan todos juntos o ninguno, cada uno
 * con su comisión automática en su fecha de cobro.
 */
export async function createCheckInstallments(
  base: Omit<CreateMovementInput, "amount" | "check" | "type" | "isGuarantee" | "needsInvoice">,
  rows: CheckInstallmentInput[],
  creator: MovementCreator,
): Promise<string[]> {
  const issue = resolveMovementDate(base.dateKey);
  if (!issue.ok) throw new MovementCreateError(issue.error);
  const valid = validateCheckInstallments(rows, issue.createdAt);
  if (!valid.ok) throw new MovementCreateError(valid.error);
  const prepared: PreparedMovement[] = [];
  for (const [i, row] of rows.entries()) {
    prepared.push(
      await prepareMovement(
        {
          ...base,
          type: "expense",
          isGuarantee: false,
          needsInvoice: false,
          description: installmentDescription(base.description, i, rows.length),
          amount: row.amount,
          check: { number: row.number, debitDateKey: row.debitDateKey },
        },
        creator,
      ),
    );
  }
  const ids = await prisma.$transaction(async (tx) => {
    const created: string[] = [];
    for (const p of prepared) created.push(await persistMovement(tx, p, creator));
    return created;
  });
  revalidateMovement(null);
  return ids;
}
