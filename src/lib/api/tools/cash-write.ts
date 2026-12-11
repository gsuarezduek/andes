import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCashMovementRow } from "@/lib/cash";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { MovementCreateError, createMovement } from "@/lib/cash-movement-create";
import { MovementEditError, applyMovementDelete, assertMovementDeletable } from "@/lib/cash-movement-edit";
import { agentDeleteBlocker, AGENT_DELETE_WINDOW_HOURS } from "@/lib/api/agent-delete";
import { MOVEMENT_DATE_MAX_DAYS_BACK } from "@/lib/cash-movement-date";
import { API_SCOPES } from "@/lib/api/token-format";
import { appUrl, dayKey, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";
import { movementView } from "@/lib/api/tools/cash";

/**
 * Carga de Caja por agentes (v167), con el alcance `cash:write`. Pasa por la
 * misma función que el formulario de Caja (`createMovement`): comisión del
 * medio de pago, facturación automática y desverificación de la reserva
 * incluidas. Queda a nombre del dueño del token y marcada con el token.
 * Con el mismo alcance, el agente puede borrar lo que cargó ese token en las
 * últimas horas (v168), con el mismo borrado que Caja.
 */

const createCashMovement = defineTool({
  name: "create_cash_movement",
  title: "Cargar un ingreso o egreso de Caja",
  scope: API_SCOPES.cashWrite,
  description: `Carga un ingreso (income) o egreso (expense) en Caja, igual que «+ Ingreso / + Egreso». Las cuentas salen de list_accounts y las categorías de list_expense_categories. En un egreso, account_id es el Origen y recipient_account_id el Destino opcional (una cuenta ajena: proveedor, asociado o gastos varios). Si la cuenta tiene requires_note, mandá account_note. date: un día anterior para algo que pasó otro día (hasta ${MOVEMENT_DATE_MAX_DAYS_BACK} días atrás, nunca futuro); vacío = ahora. Si el medio de pago tiene comisión, se genera sola, salvo en un egreso de una categoría de comisiones (is_commission en list_expense_categories) o con skip_commission: true (para comisiones que ya cobró la cuenta u otros débitos que no llevan comisión). Mandá siempre un request_key único por movimiento: si reintentás con la misma clave, devuelve el ya cargado en vez de duplicarlo. Para deshacer una carga equivocada, delete_cash_movement (solo lo que cargó este token, dentro de ${AGENT_DELETE_WINDOW_HOURS} h); no se puede editar desde acá.`,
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
          dateKey: args.date,
          skipCommission: args.skip_commission,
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
      include: { _count: { select: { edits: { where: { action: "updated" } } } } },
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
    const editor = { id: actor.userId, name: `${actor.userName} · vía agente «${actor.tokenName}»` };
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

export const CASH_WRITE_TOOLS = [createCashMovement, deleteCashMovement];
