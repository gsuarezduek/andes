import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCashMovementRow } from "@/lib/cash";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { MovementCreateError, createMovement } from "@/lib/cash-movement-create";
import {
  MovementEditError,
  applyMovementDelete,
  applyMovementDetailsEdit,
  assertMovementDeletable,
  type MovementDetailsEdit,
} from "@/lib/cash-movement-edit";
import { agentDeleteBlocker, AGENT_DELETE_WINDOW_HOURS } from "@/lib/api/agent-delete";
import { MOVEMENT_DATE_MAX_DAYS_BACK, resolveMovementRedate } from "@/lib/cash-movement-date";
import { formatDateInput } from "@/lib/datetime";
import type { ApiActor } from "@/lib/api/auth";
import { API_SCOPES } from "@/lib/api/token-format";
import { appUrl, dayKey, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";
import { movementView } from "@/lib/api/tools/cash";
import { CheckActionError, changeCheckDebitDate } from "@/lib/deferred-checks-server";

/**
 * Carga de Caja por agentes (v167), con el alcance `cash:write`. Pasa por la
 * misma función que el formulario de Caja (`createMovement`): comisión del
 * medio de pago, facturación automática y desverificación de la reserva
 * incluidas. Queda a nombre del dueño del token y marcada con el token.
 * Con el mismo alcance, el agente puede borrar lo que cargó ese token en las
 * últimas horas (v168), con el mismo borrado que Caja, y corregir fecha,
 * categoría y detalle de cualquier movimiento (v190, para conciliar).
 */

/** Nombre congelado de lo que hace un agente: el dueño del token y el token. */
function agentEditor(actor: ApiActor) {
  return { id: actor.userId, name: `${actor.userName} · vía agente «${actor.tokenName}»` };
}

const createCashMovement = defineTool({
  name: "create_cash_movement",
  title: "Cargar un ingreso o egreso de Caja",
  scope: API_SCOPES.cashWrite,
  description: `Carga un ingreso (income) o egreso (expense) en Caja, igual que «+ Ingreso / + Egreso». Las cuentas salen de list_accounts y las categorías de list_expense_categories. En un egreso, account_id es el Origen y recipient_account_id el Destino opcional (una cuenta ajena: proveedor, asociado o gastos varios). Si la cuenta tiene requires_note, mandá account_note. date: un día anterior para algo que pasó otro día (hasta ${MOVEMENT_DATE_MAX_DAYS_BACK} días atrás, nunca futuro); vacío = ahora. Si el medio de pago tiene comisión, se genera sola, salvo en un egreso de una categoría de comisiones (is_commission en list_expense_categories) o con skip_commission: true (para comisiones que ya cobró la cuenta u otros débitos que no llevan comisión). Mandá siempre un request_key único por movimiento: si reintentás con la misma clave, devuelve el ya cargado en vez de duplicarlo. Para deshacer una carga equivocada, delete_cash_movement (solo lo que cargó este token, dentro de ${AGENT_DELETE_WINDOW_HOURS} h); para corregir fecha, categoría o detalle, update_cash_movement (monto, cuenta y tipo no se editan desde acá). Un rendimiento de fondos no es un ingreso: va con create_fund_yield. Egreso pagado con cheque diferido: mandá debit_date (fecha de cobro estimada, puede ser futura) y opcionalmente check_number e issue_date (fecha de emisión, mismas reglas que date; usá una de las dos). La emisión es la fecha del gasto (Reportes); el saldo de la cuenta lo resta recién en debit_date, y la comisión automática se genera en esa fecha. Solo desde una cuenta propia.`,
  input: z.object({
    type: z.enum(["income", "expense"]),
    amount: z.number().positive().max(1_000_000_000).describe("Monto, positivo"),
    currency: z.enum(["ars", "usd"]).default("ars"),
    description: z.string().trim().min(1).max(500).describe("Detalle, como se vería en Caja"),
    account_id: z.string().min(1).describe("Cuenta / medio de pago (en un egreso, el Origen)"),
    account_note: z.string().trim().max(300).optional().describe("Aclaración si la cuenta tiene requires_note"),
    recipient_account_id: z.string().optional().describe("Solo egreso: Destino, una cuenta ajena"),
    recipient_account_note: z.string().trim().max(300).optional(),
    category_id: z.string().optional().describe("Solo egreso: categoría"),
    date: dayKey("Fecha del movimiento").optional(),
    check_number: z.string().trim().min(1).max(50).optional().describe("Solo egreso con cheque: N° de cheque"),
    issue_date: dayKey("Solo egreso con cheque: fecha de emisión (igual que date)").optional(),
    debit_date: dayKey("Egreso pagado con cheque diferido: fecha de cobro estimada (puede ser futura)").optional(),
    rental_id: z.string().optional().describe("Vincular a una reserva de auto (id de Andes)"),
    booking_id: z.number().int().positive().optional().describe("Vincular a una reserva de auto por su N° de la web"),
    room_booking_id: z.string().optional().describe("Vincular a una estadía de Habitaciones"),
    is_guarantee: z.boolean().default(false).describe("Garantía/depósito del cliente (se devuelve, no es un cobro)"),
    skip_commission: z
      .boolean()
      .default(false)
      .describe("Solo egreso: no generar la comisión automática del medio de pago"),
    needs_invoice: z.boolean().default(false).describe("Solo ingreso: hay que facturarlo"),
    invoicing_name: z.string().trim().max(200).optional().describe("Nombre o razón social, si needs_invoice"),
    invoicing_cuit: z.string().trim().max(20).optional().describe("CUIT, si needs_invoice"),
    request_key: z.string().trim().min(1).max(100).optional().describe("Clave única del pedido, para no duplicar al reintentar"),
  }),
  async run(args, actor) {
    if (args.type === "income" && (args.recipient_account_id || args.category_id)) {
      throw new ToolInputError("Destino y categoría son solo para egresos.");
    }
    if (args.type === "expense" && args.needs_invoice) throw new ToolInputError("Solo un ingreso se marca para facturar.");
    if (args.type === "income" && args.skip_commission) throw new ToolInputError("skip_commission es solo para egresos.");
    // Cheque diferido (v205).
    if ((args.check_number || args.issue_date) && !args.debit_date) {
      throw new ToolInputError("Un cheque necesita debit_date (la fecha de cobro estimada).");
    }
    if (args.debit_date && args.type !== "expense") throw new ToolInputError("Solo un egreso se paga con cheque.");
    if (args.debit_date && args.is_guarantee) throw new ToolInputError("Una garantía no se paga con cheque.");
    if (args.issue_date && args.date && args.issue_date !== args.date) {
      throw new ToolInputError("Mandá la fecha de emisión en date o en issue_date, no las dos.");
    }
    if ([args.rental_id, args.booking_id, args.room_booking_id].filter((v) => v != null).length > 1) {
      throw new ToolInputError("Vinculá a una sola reserva: rental_id, booking_id o room_booking_id.");
    }
    let rentalId = args.rental_id;
    if (args.booking_id != null) {
      const rental = await prisma.rental.findFirst({ where: { wpBookingId: args.booking_id }, select: { id: true } });
      if (!rental) throw new ToolInputError("No hay ninguna reserva con ese N° de la web.");
      rentalId = rental.id;
    }

    let result;
    try {
      result = await createMovement(
        {
          type: args.type,
          description: args.description,
          amount: args.amount,
          currency: args.currency,
          paymentMethodId: args.account_id,
          paymentMethodNote: args.account_note,
          recipientPaymentMethodId: args.recipient_account_id,
          recipientPaymentMethodNote: args.recipient_account_note,
          categoryId: args.category_id,
          rentalId,
          roomBookingId: args.room_booking_id,
          isGuarantee: args.is_guarantee,
          needsInvoice: args.needs_invoice,
          invoicingName: args.invoicing_name,
          invoicingCuit: args.invoicing_cuit,
          dateKey: args.issue_date ?? args.date,
          skipCommission: args.skip_commission,
          check: args.debit_date ? { number: args.check_number, debitDateKey: args.debit_date } : undefined,
        },
        {
          id: actor.userId,
          name: actor.userName,
          apiToken: { id: actor.tokenId, name: actor.tokenName, requestKey: args.request_key },
          strictAccounts: { hiddenAccountIds: await financeOnlyAccountIds(actor.canSeeFinanceOnly) },
        },
      );
    } catch (e) {
      if (e instanceof MovementCreateError) throw new ToolInputError(e.message);
      throw e;
    }

    const [row, commission] = await Promise.all([
      getCashMovementRow(result.id),
      prisma.cashMovement.findFirst({ where: { commissionSourceId: result.id, deletedAt: null }, select: { id: true } }),
    ]);
    const commissionRow = commission ? await getCashMovementRow(commission.id) : null;
    return {
      // false = ya estaba cargado con ese request_key: no se cargó de nuevo.
      created: !result.duplicate,
      movement: row ? movementView(row) : { id: result.id },
      commission: commissionRow ? movementView(commissionRow) : null,
      url: appUrl("/caja"),
    };
  },
});

const deleteCashMovement = defineTool({
  name: "delete_cash_movement",
  title: "Borrar un movimiento que cargó este agente",
  scope: API_SCOPES.cashWrite,
  destructive: true,
  description: `Borra un ingreso o egreso que cargó este mismo token con create_cash_movement, igual que «Eliminar» en Caja: se lleva su comisión automática, lo saca de los pagos de la reserva y queda en el historial con el motivo. Solo dentro de las ${AGENT_DELETE_WINDOW_HOURS} h desde que se cargó, si nadie del equipo lo editó, no está facturado y no es una garantía ya devuelta o cobrada. Lo cargado por personas o por otro token no se puede borrar desde acá. Confirmá con el usuario antes de borrar.`,
  input: z.object({
    id: z.string().min(1).describe("Id del movimiento (lo devolvió create_cash_movement, o list_cash_movements con only_this_agent)"),
    reason: z.string().trim().min(1).max(300).describe("Motivo, queda en el historial del movimiento"),
  }),
  async run(args, actor) {
    const existing = await prisma.cashMovement.findUnique({
      where: { id: args.id },
      // Ediciones de personas (o de otro token): las de este mismo agente con
      // update_cash_movement (v190) no lo frenan.
      include: {
        _count: {
          select: {
            edits: { where: { action: "updated", OR: [{ apiTokenId: null }, { apiTokenId: { not: actor.tokenId } }] } },
          },
        },
      },
    });
    if (!existing || existing.commissionSourceId) throw new ToolInputError("No hay ningún movimiento con ese id que hayas cargado vos.");
    const blocker = agentDeleteBlocker(
      {
        apiTokenId: existing.apiTokenId,
        deletedAt: existing.deletedAt,
        loadedAt: existing.recordedAt ?? existing.createdAt,
        humanEdits: existing._count.edits,
      },
      actor.tokenId,
    );
    if (blocker) throw new ToolInputError(blocker);

    const before = await getCashMovementRow(existing.id);
    const commission = await prisma.cashMovement.findFirst({
      where: { commissionSourceId: existing.id, deletedAt: null },
      select: { id: true },
    });
    // Nombre congelado del borrado y del historial: quién es dueño del token y que fue el agente.
    const editor = agentEditor(actor);
    try {
      assertMovementDeletable(existing);
      await prisma.$transaction((tx) => applyMovementDelete(tx, existing, args.reason, editor));
    } catch (e) {
      if (e instanceof MovementEditError) throw new ToolInputError(e.message);
      throw e;
    }
    revalidatePath("/caja");
    revalidatePath("/caja/saldos/[id]", "page");

    return {
      deleted: true,
      deleted_at: when(new Date()),
      movement: before ? movementView(before) : { id: existing.id },
      commission_deleted: commission != null,
    };
  },
});

const NOT_FOUND = "No hay ningún movimiento con ese id.";

const updateCashMovement = defineTool({
  name: "update_cash_movement",
  title: "Corregir fecha, categoría o detalle de un movimiento",
  scope: API_SCOPES.cashWrite,
  description: `Corrige la fecha, la categoría (solo egresos, ids de list_expense_categories) y/o el detalle de un ingreso o egreso de Caja, aunque lo haya cargado una persona: es para conciliar. Nunca cambia el monto, la cuenta ni el tipo. date: el día correcto (hasta ${MOVEMENT_DATE_MAX_DAYS_BACK} días atrás, nunca futuro); conserva la hora del movimiento. Si el movimiento tiene comisión automática, al cambiar la fecha la comisión se mueve al mismo día y al pasar el egreso a una categoría de comisiones (is_commission) la comisión se elimina; editar nunca crea una comisión nueva. Queda en el historial del movimiento con el motivo y «vía agente». No se usa con garantías ni para cambiar la fecha de una comisión automática suelta (sigue a la del movimiento que la originó). Confirmá con el usuario antes de editar.`,
  input: z.object({
    id: z.string().min(1).describe("Id del movimiento (de list_cash_movements)"),
    date: dayKey("Fecha correcta del movimiento").optional(),
    category_id: z.string().min(1).optional().describe("Solo egreso: categoría correcta"),
    description: z.string().trim().min(1).max(500).optional().describe("Detalle correcto, como se vería en Caja"),
    reason: z.string().trim().min(1).max(300).describe("Motivo, queda en el historial del movimiento"),
  })
    // Monto, cuenta o tipo no se editan: mandarlos es un error, no se ignoran en silencio.
    .strict(),
  async run(args, actor) {
    if (args.date == null && args.category_id == null && args.description == null) {
      throw new ToolInputError("Mandá al menos uno de date, category_id o description.");
    }
    const existing = await prisma.cashMovement.findUnique({ where: { id: args.id } });
    const hidden = await financeOnlyAccountIds(actor.canSeeFinanceOnly);
    if (
      !existing ||
      (existing.type !== "income" && existing.type !== "expense") ||
      [existing.paymentMethodId, existing.recipientPaymentMethodId].some((id) => id != null && hidden.includes(id))
    ) {
      throw new ToolInputError(NOT_FOUND);
    }
    if (existing.deletedAt) throw new ToolInputError("Ese movimiento está eliminado.");
    if (existing.isGuarantee || existing.guaranteeSourceId) {
      throw new ToolInputError("Las garantías y lo que sale de resolverlas se corrigen desde Caja → Garantías.");
    }

    const edit: MovementDetailsEdit = {};
    if (args.date != null) {
      if (existing.commissionSourceId) {
        throw new ToolInputError(
          "La fecha de una comisión automática sigue a la del movimiento que la originó: cambiá la fecha de ese movimiento.",
        );
      }
      const date = resolveMovementRedate(args.date, existing.createdAt);
      if (!date.ok) throw new ToolInputError(date.error);
      // Cheque diferido (v205): `date` es la emisión; no puede quedar después del cobro.
      if (existing.isCheck && existing.debitDate && args.date > formatDateInput(existing.debitDate)) {
        throw new ToolInputError(
          "La fecha de emisión de un cheque no puede ser posterior a su fecha de cobro: corregí primero la de cobro con update_check_debit_date.",
        );
      }
      if (date.changed) edit.createdAt = date.createdAt;
    }
    if (args.category_id != null) {
      if (existing.type !== "expense") throw new ToolInputError("La categoría es solo para egresos.");
      const category = await prisma.cashMovementCategory.findUnique({
        where: { id: args.category_id },
        select: { id: true, name: true, active: true },
      });
      if (!category || !category.active) throw new ToolInputError("Categoría inválida: usá una de list_expense_categories.");
      edit.category = { id: category.id, name: category.name };
    }
    if (args.description != null) edit.description = args.description;

    const changes = await prisma.$transaction((tx) =>
      applyMovementDetailsEdit(tx, existing, edit, args.reason, { ...agentEditor(actor), apiTokenId: actor.tokenId }),
    );
    if (changes.length > 0) {
      revalidatePath("/caja");
      revalidatePath("/caja/saldos/[id]", "page");
      revalidateTag("reports", "max");
    }

    const [row, commission] = await Promise.all([
      getCashMovementRow(existing.id),
      prisma.cashMovement.findFirst({ where: { commissionSourceId: existing.id, deletedAt: null }, select: { id: true } }),
    ]);
    const commissionRow = commission ? await getCashMovementRow(commission.id) : null;
    return {
      // false = ya tenía esos valores: no se cambió nada ni quedó en el historial.
      updated: changes.length > 0,
      changes: changes.map((c) => ({ field: c.field, from: c.from, to: c.to })),
      movement: row ? movementView(row) : { id: existing.id },
      commission: commissionRow ? movementView(commissionRow) : null,
    };
  },
});

const updateCheckDebitDate = defineTool({
  name: "update_check_debit_date",
  title: "Corregir la fecha de cobro de un cheque",
  scope: API_SCOPES.cashWrite,
  description:
    "Cambia la fecha de cobro (debit_date) de un cheque diferido, por ejemplo si el banco lo debitó otro día que el estimado: el saldo de la cuenta y su evolución se mueven a la fecha nueva, igual que «Cambiar fecha» en Caja → Cheques diferidos. Puede ser futura (vuelve a pendiente) o pasada (queda debitado), nunca anterior a la emisión. La comisión automática del cheque se mueve con él. Queda en el historial del movimiento con el motivo y «vía agente». No cambia la fecha de emisión (para eso, update_cash_movement con date). Ids de list_pending_checks. Confirmá con el usuario antes de editar.",
  input: z
    .object({
      id: z.string().min(1).describe("Id del cheque (de list_pending_checks o list_cash_movements)"),
      debit_date: dayKey("Fecha de cobro correcta"),
      reason: z.string().trim().min(1).max(300).describe("Motivo, queda en el historial del movimiento"),
    })
    .strict(),
  async run(args, actor) {
    let changes;
    try {
      changes = await changeCheckDebitDate(
        { id: args.id, dateKey: args.debit_date, reason: args.reason, canSeeFinanceOnly: actor.canSeeFinanceOnly },
        { ...agentEditor(actor), apiTokenId: actor.tokenId },
      );
    } catch (e) {
      if (e instanceof CheckActionError) throw new ToolInputError(e.message);
      throw e;
    }
    if (changes.length > 0) {
      revalidatePath("/caja");
      revalidatePath("/caja/cheques");
      revalidatePath("/caja/saldos/[id]", "page");
      revalidateTag("reports", "max");
    }
    const row = await getCashMovementRow(args.id);
    return {
      // false = ya tenía esa fecha: no se cambió nada ni quedó en el historial.
      updated: changes.length > 0,
      changes: changes.map((c) => ({ field: c.field, from: c.from, to: c.to })),
      movement: row ? movementView(row) : { id: args.id },
    };
  },
});

export const CASH_WRITE_TOOLS = [createCashMovement, updateCashMovement, deleteCashMovement, updateCheckDebitDate];
