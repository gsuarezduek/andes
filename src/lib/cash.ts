import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type CashMovementChangeRequest } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { paymentAdjustedAmount, type RentalPayment } from "@/lib/contract";
import type { FieldChange } from "@/lib/movement-audit";
import { monthRangeUtc, resolveCashPeriod, type CashPeriod } from "@/lib/cash-period";
import { resolveToPrincipal } from "@/lib/third-party-accounts";
import { applyTransfersToBalances, bitcoinBalances, type BitcoinBalance } from "@/lib/account-transfers";
import { emptyCurrencyTotals, sumByCurrency, type Currency, type CurrencyTotals } from "@/lib/currency";
import { vehicleDisplayName } from "@/lib/vehicle-ui";
import { computeRentalPayments } from "@/lib/rental-payments";
import { fundBalance } from "@/lib/investment-funds";
import { getAdjustmentEvents } from "@/lib/cash-count-adjustments";
import { BALANCE_MOVEMENT_WHERE } from "@/lib/guarantee-balance";
import { balanceDate, checkStatus, debitedWhere, isDebited, pendingDebitWhere, type CheckStatus } from "@/lib/deferred-check";
import { bookingGuestLabel } from "@/lib/rooms/queries";
import { WEB_ORDER_SELECT, webOrderNumber } from "@/lib/vikrentcar";
import { isUsdPricing } from "@/lib/rental-currency";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";
import {
  buildBalanceHistory,
  balanceHistoryFrom,
  balanceHistoryPeriodDays,
  type BalanceEvent,
  type BalancePoint,
  type BalanceHistoryPeriod,
  type BalanceHistoryGranularity,
} from "@/lib/balance-history";

// El tipo/las constantes/las funciones puras del filtro de fecha (Hoy/Semana/
// Mes/fecha puntual) viven en `cash-period.ts`, sin "server-only" — así el
// client component que dibuja el selector (`cash-period-picker.tsx`) puede
// importarlas sin arrastrar Prisma. Re-exportadas acá para no tener que
// cambiar los imports del resto del código de servidor (page.tsx, etc.).
export {
  monthRangeUtc,
  mondayOf,
  resolveCashPeriod,
  parseCashPeriod,
  cashPeriodSearch,
  DEFAULT_CASH_PERIOD,
  CASH_PERIOD_OPTIONS,
  type CashPeriod,
} from "@/lib/cash-period";

function monthOf(date: Date): string {
  return formatDateInput(date).slice(0, 7);
}

/**
 * `createdById` nulo en un CashMovement solo pasa por un único camino: el
 * import automático de la seña desde VikRentCar (`importBookingPayment` en
 * `sync/booking-upsert.ts`, el único `cashMovement.create` del código que no
 * pasa `createdById`). Nunca es "no sabemos quién lo cargó" — mostrar esto en
 * vez de un "—" ambiguo evita que se lea como un dato faltante.
 */
export const AUTO_IMPORT_CREATOR_LABEL = "Web (VikRentCar)";

export function currentMonth(): string {
  return monthOf(new Date());
}

export type CashMovementRow = {
  id: string;
  type: "income" | "expense";
  description: string;
  amount: number;
  currency: Currency;
  paymentMethodId: string | null;
  paymentMethodName: string;
  paymentMethodNote: string | null;
  // Destino de un Egreso: cuenta ajena a la que se le pagó. Opcional — no
  // todo egreso tiene una cuenta ajena puntual. No se usa en Ingresos.
  recipientPaymentMethodId: string | null;
  recipientPaymentMethodName: string | null;
  recipientPaymentMethodNote: string | null;
  // Categoría opcional de un Egreso (ver `CashMovementCategory`) — siempre
  // null en un Ingreso.
  categoryId: string | null;
  categoryName: string | null;
  // Importado automático desde VikRentCar sin poder resolver el medio de pago
  // real — falta que alguien lo confirme (ver `confirmCashMovementPaymentMethod`).
  needsConfirmation: boolean;
  // Egreso generado solo por la comisión de un ingreso (ver
  // `PaymentMethod.commissionPercent`) — se muestra con una marca en el detalle.
  isCommission: boolean;
  rentalId: string | null;
  rentalClientName: string | null;
  // Nº de orden de VikRentCar de la reserva vinculada (si tiene) — para poder
  // buscar un movimiento por número de reserva (ver `getCashSearchIndex`).
  rentalBookingId: string | null;
  // Alternativa a `rentalId`: cobro de una reserva de habitación (ver
  // `RoomBooking`) — nunca los dos a la vez. `roomId` viaja aparte porque la
  // URL de la ficha de la reserva necesita los dos (`/rooms/{roomId}/bookings/{roomBookingId}`).
  roomBookingId: string | null;
  roomId: string | null;
  roomBookingLabel: string | null;
  createdByName: string;
  createdAt: Date;
  // Cuándo se cargó de verdad, si se cargó con una fecha anterior (v163).
  recordedAt: Date | null;
  // Cheque diferido (v205): `createdAt` es la emisión; `debitDate`, el cobro
  // (la fecha que usa el saldo). `debitDate` también lo lleva la comisión
  // automática de un cheque; `checkStatus` solo el cheque (null en el resto).
  isCheck: boolean;
  checkNumber: string | null;
  debitDate: Date | null;
  checkStatus: CheckStatus | null;
  /** Tiene fecha de cobro y todavía no llegó: no restó del saldo (cheque o su comisión). */
  pendingDebit: boolean;
  debitConfirmedAt: Date | null;
  debitConfirmedByName: string | null;
  // Token del agente que lo cargó por la API (v167), o null.
  apiTokenId: string | null;
  apiTokenName: string | null;
  // Última edición real (no borrado) de este movimiento, si tiene — se
  // muestra en el lugar mismo donde se ve el movimiento (no en una sección
  // aparte), dentro del modal de `MovementRow`.
  lastEditedByName: string | null;
  lastEditedAt: Date | null;
  // Si esa edición la pidió un empleado, quién la aprobó.
  lastEditApprovedByName: string | null;
  // Último pedido de cambio de un empleado sobre este movimiento (ver
  // `CashMovementChangeRequest`) — se muestra si está pendiente o rechazado.
  changeRequest: CashChangeRequestView | null;
  // Ciclo de vida de una garantía (ver comentario en el schema) — solo
  // tienen sentido en la fila que la tomó (`isGuarantee && type === "income"`);
  // en cualquier otra fila quedan todos `null`. `guaranteeResolvedAt` nulo =
  // todavía activa.
  guaranteeResolvedAt: Date | null;
  guaranteeChargedAmount: number | null;
  guaranteeReturnedAmount: number | null;
  guaranteeResolvedByName: string | null;
  // Hay que facturar este ingreso (ver comentario de `needsInvoice` en el
  // schema) — nunca true en un Egreso. `invoicedAt` nulo = pendiente.
  needsInvoice: boolean;
  // Entró a Facturación solo por la cuenta (ver `CashMovement.invoiceAuto`).
  invoiceAuto: boolean;
  // La cuenta factura sola (`PaymentMethod.autoInvoice`): no se puede quitar de Facturación.
  accountAutoInvoice: boolean;
  // Se puede mandar a Facturación: ingreso que no es (ni sale de) una garantía.
  invoiceEligible: boolean;
  invoicingName: string | null;
  invoicingCuit: string | null;
  invoicedAt: Date | null;
  invoicedByName: string | null;
};

export type CashChangeRequestView = {
  id: string;
  kind: "update" | "delete";
  status: "pending" | "approved" | "rejected" | "cancelled";
  changes: CashMovementFieldChange[];
  note: string | null;
  requestedById: string | null;
  requestedByName: string;
  createdAt: Date;
  resolvedByName: string | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
};

export function toChangeRequestView(r: CashMovementChangeRequest): CashChangeRequestView {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    changes: Array.isArray(r.changes) ? (r.changes as CashMovementFieldChange[]) : [],
    note: r.note,
    requestedById: r.requestedById,
    requestedByName: r.requestedByName,
    createdAt: r.createdAt,
    resolvedByName: r.resolvedByName,
    resolvedAt: r.resolvedAt,
    resolutionNote: r.resolutionNote,
  };
}

export type CashPeriodDetail = {
  periodLabel: string;
  incomes: CashMovementRow[];
  expenses: CashMovementRow[];
  // Totales separados por moneda — nunca sumados entre sí (ver `src/lib/currency.ts`).
  totalIncome: CurrencyTotals;
  totalExpense: CurrencyTotals;
  net: CurrencyTotals;
};

// Selección compartida entre `findMovements` y `getGuarantees` (esta última
// no puede reusar `findMovements` tal cual para traer los movimientos
// derivados de una garantía — ver más abajo — porque esos mezclan
// `isGuarantee` true/false, y `findMovements` fuerza uno de los dos).
const MOVEMENT_INCLUDE = {
  rental: { select: { clientName: true, wpBookingId: true } },
  roomBooking: {
    select: {
      roomId: true,
      guestName: true,
      externalLabel: true,
      isBlock: true,
      source: true,
      room: { select: { name: true } },
    },
  },
  edits: { where: { action: "updated" as const }, orderBy: { createdAt: "desc" as const }, take: 1 },
  paymentMethod: { select: { autoInvoice: true, ownership: true } },
  changeRequests: { orderBy: { createdAt: "desc" as const }, take: 1 },
} satisfies Prisma.CashMovementInclude;

type RawMovement = Prisma.CashMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

function toCashMovementRow(r: RawMovement): CashMovementRow {
  return {
    id: r.id,
    type: r.type as "income" | "expense",
    description: r.description,
    amount: Number(r.amount),
    currency: r.currency,
    paymentMethodId: r.paymentMethodId,
    paymentMethodName: r.paymentMethodName,
    paymentMethodNote: r.paymentMethodNote,
    recipientPaymentMethodId: r.recipientPaymentMethodId,
    recipientPaymentMethodName: r.recipientPaymentMethodName,
    recipientPaymentMethodNote: r.recipientPaymentMethodNote,
    categoryId: r.categoryId,
    categoryName: r.categoryName,
    needsConfirmation: r.needsConfirmation,
    isCommission: r.commissionSourceId != null,
    rentalId: r.rentalId,
    rentalClientName: r.rental?.clientName ?? null,
    rentalBookingId: r.rental?.wpBookingId != null ? String(r.rental.wpBookingId) : null,
    roomBookingId: r.roomBookingId,
    roomId: r.roomBooking?.roomId ?? null,
    roomBookingLabel: r.roomBooking
      ? `${bookingGuestLabel(r.roomBooking)} — ${r.roomBooking.room.name}`
      : null,
    createdByName: r.createdByName ?? AUTO_IMPORT_CREATOR_LABEL,
    createdAt: r.createdAt,
    recordedAt: r.recordedAt,
    isCheck: r.isCheck,
    checkNumber: r.checkNumber,
    debitDate: r.debitDate,
    checkStatus: r.isCheck ? checkStatus(r) : null,
    pendingDebit: !isDebited(r),
    debitConfirmedAt: r.debitConfirmedAt,
    debitConfirmedByName: r.debitConfirmedByName,
    apiTokenId: r.apiTokenId,
    apiTokenName: r.apiTokenName,
    lastEditedByName: r.edits[0]?.editedByName ?? null,
    lastEditedAt: r.edits[0]?.createdAt ?? null,
    lastEditApprovedByName: r.edits[0]?.approvedByName ?? null,
    changeRequest: r.changeRequests[0] ? toChangeRequestView(r.changeRequests[0]) : null,
    guaranteeResolvedAt: r.guaranteeResolvedAt,
    guaranteeChargedAmount: r.guaranteeChargedAmount != null ? Number(r.guaranteeChargedAmount) : null,
    guaranteeReturnedAmount: r.guaranteeReturnedAmount != null ? Number(r.guaranteeReturnedAmount) : null,
    guaranteeResolvedByName: r.guaranteeResolvedByName,
    needsInvoice: r.needsInvoice,
    invoiceAuto: r.invoiceAuto,
    accountAutoInvoice: r.paymentMethod?.ownership === "own" && r.paymentMethod.autoInvoice,
    invoiceEligible: r.type === "income" && !r.isGuarantee && r.guaranteeSourceId == null,
    invoicingName: r.invoicingName,
    invoicingCuit: r.invoicingCuit,
    invoicedAt: r.invoicedAt,
    invoicedByName: r.invoicedByName,
  };
}

async function findMovements(
  where: Prisma.CashMovementWhereInput,
  opts?: { take?: number; guaranteeOnly?: boolean; excludeAccountIds?: string[] },
): Promise<CashMovementRow[]> {
  const rows = await prisma.cashMovement.findMany({
    // Nunca trae deudas de proveedor (`type: "debt"`) — esas viven en
    // `src/lib/providers.ts`, no son un ingreso/egreso de caja real todavía.
    // Tampoco mezcla Garantías con Movimientos reales (y viceversa, con
    // `guaranteeOnly`) — ver `getGuarantees` y el comentario de
    // `isGuarantee` en el schema.
    where: {
      type: { in: ["income", "expense"] },
      isGuarantee: !!opts?.guaranteeOnly,
      ...where,
      deletedAt: null,
      // Una cuenta `PaymentMethod.financeOnly` no debe asomar ni como medio
      // ni como destino para quien no tenga acceso de Finanzas. Ojo: un
      // `notIn` solo en Prisma descarta también las filas con el campo en
      // null (NOT IN de SQL) — sin el `OR null`, se perdían todos los
      // movimientos sin destino (todos los ingresos) y los importados sin
      // medio de pago.
      ...(opts?.excludeAccountIds?.length
        ? {
            AND: [
              { OR: [{ paymentMethodId: null }, { paymentMethodId: { notIn: opts.excludeAccountIds } }] },
              {
                OR: [
                  { recipientPaymentMethodId: null },
                  { recipientPaymentMethodId: { notIn: opts.excludeAccountIds } },
                ],
              },
            ],
          }
        : {}),
    },
    include: MOVEMENT_INCLUDE,
    orderBy: { createdAt: "desc" },
    ...(opts?.take ? { take: opts.take } : {}),
  });
  return rows.map(toCashMovementRow);
}

/**
 * Un movimiento puntual, en el mismo shape que consume `MovementDetailModal`
 * — usado para mostrar de una el detalle de un Ingreso/Egreso recién cargado
 * (ver `createCashMovement`) sin tener que esperar a que se re-liste.
 */
export async function getCashMovementRow(id: string): Promise<CashMovementRow | null> {
  const row = await prisma.cashMovement.findUnique({ where: { id }, include: MOVEMENT_INCLUDE });
  return row ? toCashMovementRow(row) : null;
}


/**
 * Ingresos importados automáticamente desde VikRentCar cuyo medio de pago no
 * se pudo resolver — independiente del período visible en Caja (no importa
 * cuándo llegó la seña: hasta que alguien lo confirme, sigue pendiente).
 */
export async function getUnconfirmedCashMovements(canSeeFinanceOnly = true): Promise<CashMovementRow[]> {
  return findMovements(
    { needsConfirmation: true },
    { excludeAccountIds: await financeOnlyAccountIds(canSeeFinanceOnly) },
  );
}

export type Invoicing = {
  pending: CashMovementRow[];
  completed: CashMovementRow[];
};

/**
 * Ingresos marcados "Hay que facturar" (ver `needsInvoice` en el schema),
 * separados entre pendientes (`invoicedAt` nulo) y ya facturados — Caja →
 * Facturación. Independiente del período visible en Caja: no importa cuándo
 * se cargó, sigue pendiente hasta que alguien lo marque facturado.
 */
export async function getInvoicing(canSeeFinanceOnly = true): Promise<Invoicing> {
  const excludeAccountIds = await financeOnlyAccountIds(canSeeFinanceOnly);
  const [pending, completed] = await Promise.all([
    findMovements({ needsInvoice: true, invoicedAt: null }, { excludeAccountIds }),
    findMovements({ needsInvoice: true, invoicedAt: { not: null } }, { excludeAccountIds }),
  ]);
  return { pending, completed };
}

/**
 * Las reservas que terminaron antes de esta fecha no entran en la alerta
 * urgente: son de las pruebas de los primeros tiempos del sistema y sus
 * saldos no significan plata real pendiente. (Devolución desde el 20/09/2026, hora de Mendoza.)
 */
export const UNPAID_ALERT_SINCE = mendozaWallTimeToUtc("2026-09-20T00:00");

export type UnpaidFinishedRental = {
  id: string;
  clientName: string;
  bookingId: string | null;
  vehicleLabel: string;
  endAt: Date;
  total: number | null;
  paid: number | null;
  balance: number;
};

/**
 * Alquileres ya devueltos (`finished`) que quedaron con saldo pendiente — no
 * debería pasar (se cobra todo antes de cerrar la devolución), así que si
 * aparece algo se muestra como urgente en Caja. Mismo cálculo de saldo que el
 * resto de la app (`computeRentalPayments`); sin datos suficientes para saber
 * el saldo (`balance` nulo) no se marca nada. Un saldo condonado por un admin
 * (`RentalWriteOff`) ya viene descontado. Solo desde `UNPAID_ALERT_SINCE`.
 * Independiente del período.
 */
export async function getUnpaidFinishedRentals(): Promise<UnpaidFinishedRental[]> {
  const rentals = await prisma.rental.findMany({
    where: { status: "finished", endAt: { gte: UNPAID_ALERT_SINCE } },
    orderBy: { endAt: "desc" },
    select: {
      id: true,
      clientName: true,
      ...WEB_ORDER_SELECT,
      endAt: true,
      pricing: true,
      bookingTotal: true,
      bookingPaid: true,
      vehicle: { select: { plate: true, name: true, brand: true, model: true } },
    },
  });

  const result: UnpaidFinishedRental[] = [];
  for (const r of rentals) {
    const p = computeRentalPayments(r);
    if (p.balance == null || p.balance <= 0) continue;
    result.push({
      id: r.id,
      clientName: r.clientName,
      bookingId: webOrderNumber(r) != null ? String(webOrderNumber(r)) : null,
      vehicleLabel: r.vehicle ? vehicleDisplayName(r.vehicle) : "sin unidad",
      endAt: r.endAt,
      total: p.totalRef,
      paid: p.paidSoFar,
      balance: p.balance,
    });
  }
  return result;
}

export async function getCashPeriodDetail(period: CashPeriod, canSeeFinanceOnly = true): Promise<CashPeriodDetail> {
  const { start, end, label } = resolveCashPeriod(period);
  const rows = await findMovements(
    { createdAt: { gte: start, lt: end } },
    { excludeAccountIds: await financeOnlyAccountIds(canSeeFinanceOnly) },
  );

  const incomes = rows.filter((r) => r.type === "income");
  const expenses = rows.filter((r) => r.type === "expense");
  const totalIncome = sumByCurrency(incomes);
  const totalExpense = sumByCurrency(expenses);

  return {
    periodLabel: label,
    incomes,
    expenses,
    totalIncome,
    totalExpense,
    net: { ars: totalIncome.ars - totalExpense.ars, usd: totalIncome.usd - totalExpense.usd },
  };
}

/** Una cuenta corriente de una compensación, con la principal resuelta para linkear su página. */
export type OffsetAccountRef = {
  /** La cuenta puntual (puede ser una subcuenta). Null si ya no existe: queda solo el nombre congelado. */
  id: string | null;
  name: string;
  /** Página a la que linkear: `/caja/{asociados|proveedores}/{principalId}`. */
  href: string | null;
};

/**
 * Compensación entre cuentas corrientes (v96) vista desde Movimientos: una
 * fila por par — la `offset` (pago a `payee`) y la `debt` que se contrajo con
 * `creditor` para hacerlo. No es caja: no entra en ningún total.
 */
export type CashOffsetRow = {
  id: string;
  description: string;
  amount: number;
  currency: Currency;
  createdAt: Date;
  createdByName: string;
  payee: OffsetAccountRef | null;
  creditor: OffsetAccountRef | null;
};

const OFFSET_ACCOUNT_SELECT = { id: true, name: true, parentId: true, ownership: true } as const;

function toOffsetAccountRef(
  account: { id: string; name: string; parentId: string | null; ownership: string } | null | undefined,
  frozenName: string | null,
): OffsetAccountRef | null {
  if (!account) return frozenName ? { id: null, name: frozenName, href: null } : null;
  const section = account.ownership === "associate" ? "asociados" : "proveedores";
  return {
    id: account.id,
    name: frozenName ?? account.name,
    href: `/caja/${section}/${account.parentId ?? account.id}`,
  };
}

/**
 * Compensaciones cargadas en el período, para mostrarlas aparte en
 * Movimientos (pedido del dueño: verlas sin que sumen). Solo lectura de las
 * filas `offset`; la `debt` de cada una viene por `offsetDebt`.
 */
export async function getCashPeriodOffsets(period: CashPeriod): Promise<CashOffsetRow[]> {
  const { start, end } = resolveCashPeriod(period);
  const rows = await prisma.cashMovement.findMany({
    where: { type: "offset", deletedAt: null, createdAt: { gte: start, lt: end } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      description: true,
      amount: true,
      currency: true,
      createdAt: true,
      createdByName: true,
      recipientPaymentMethodName: true,
      recipientPaymentMethod: { select: OFFSET_ACCOUNT_SELECT },
      offsetDebt: {
        select: {
          recipientPaymentMethodName: true,
          recipientPaymentMethod: { select: OFFSET_ACCOUNT_SELECT },
        },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    description: r.description,
    amount: Number(r.amount),
    currency: r.currency,
    createdAt: r.createdAt,
    createdByName: r.createdByName ?? "—",
    payee: toOffsetAccountRef(r.recipientPaymentMethod, r.recipientPaymentMethodName),
    creditor: toOffsetAccountRef(r.offsetDebt?.recipientPaymentMethod, r.offsetDebt?.recipientPaymentMethodName ?? null),
  }));
}

export type GuaranteeHistoryEntry = CashMovementRow & {
  // Movimientos que generó resolverla (el ingreso por lo cobrado, el egreso
  // por lo devuelto — puede haber uno o los dos si el cobro fue parcial). Se
  // muestran con `MovementRow`, editables como cualquier otro movimiento.
  derived: CashMovementRow[];
};

export type Guarantees = {
  active: CashMovementRow[];
  // Suma de lo tomado en las garantías activas — "en poder de la empresa
  // hoy". Ya no es tomado-histórico menos devuelto-histórico (eso mezclaba
  // para siempre movimientos ya resueltos); una garantía resuelta sale de
  // acá y pasa a `history`.
  activeTotal: CurrencyTotals;
  history: GuaranteeHistoryEntry[];
};

/**
 * Garantías/depósitos (ver `RentalPayment.isGuarantee`): cada una es la fila
 * que la tomó (`type: income, isGuarantee: true`) — activa mientras
 * `guaranteeResolvedAt` sea null. Se resuelve con "Devolver" o "Cobrar"
 * (`caja/guarantee-actions.ts`, total o parcial) y ahí sale de "activas" y
 * pasa al historial, sin volver atrás — mismo criterio de "posición real de
 * la empresa" que Saldos/Caja fuerte, admin-only (ver `caja/page.tsx`).
 */
export async function getGuarantees(canSeeFinanceOnly = true): Promise<Guarantees> {
  const excludeAccountIds = await financeOnlyAccountIds(canSeeFinanceOnly);
  const [active, resolved] = await Promise.all([
    findMovements({ type: "income", guaranteeResolvedAt: null }, { guaranteeOnly: true, excludeAccountIds }),
    findMovements({ type: "income", guaranteeResolvedAt: { not: null } }, { guaranteeOnly: true, excludeAccountIds }),
  ]);

  // Movimientos que generó resolver cada garantía (el cobro, la devolución,
  // o ambos si fue parcial) — `isGuarantee` mezclado (true/false), así que
  // no puede salir de `findMovements` (fuerza uno de los dos).
  const rawDerived =
    resolved.length === 0
      ? []
      : await prisma.cashMovement.findMany({
          where: { guaranteeSourceId: { in: resolved.map((r) => r.id) }, deletedAt: null },
          include: MOVEMENT_INCLUDE,
          orderBy: { createdAt: "asc" },
        });
  const derivedByGuaranteeId = new Map<string, CashMovementRow[]>();
  for (const r of rawDerived) {
    const list = derivedByGuaranteeId.get(r.guaranteeSourceId!) ?? [];
    list.push(toCashMovementRow(r));
    derivedByGuaranteeId.set(r.guaranteeSourceId!, list);
  }

  return {
    active,
    activeTotal: sumByCurrency(active),
    history: resolved.map((g) => ({ ...g, derived: derivedByGuaranteeId.get(g.id) ?? [] })),
  };
}

export async function getOwnCashMovements(userId: string, month: string): Promise<CashMovementRow[]> {
  const { start, end } = monthRangeUtc(month);
  return findMovements({ createdById: userId, createdAt: { gte: start, lt: end } });
}

const SEARCH_INDEX_LIMIT = 500;

/**
 * Movimientos recientes (histórico, sin acotar al período visible de Caja)
 * para el buscador por cliente/N° de reserva/detalle — filtrado client-side
 * en `CashMovementSearch` (mismo patrón que `RentalPicker`/`PaymentMethodPicker`:
 * traer una lista acotada una vez, filtrar en el navegador mientras se
 * escribe). `includeExpenses` decide si entran los egresos — un empleado no
 * admin busca solo entre ingresos (misma restricción que el resto de Caja).
 */
/**
 * Egresos que ve un empleado (v225, pedido del dueño): los que cargó otro
 * empleado, además de los suyos. Los de un admin, Finanzas, Socio o del
 * propietario no; tampoco los sin autor (importados). Una comisión automática
 * queda a nombre de quien cargó el ingreso, así que sigue la misma regla.
 */
export const EMPLOYEE_AUTHORED_WHERE = {
  createdBy: { role: "empleado", owner: false },
} satisfies Prisma.CashMovementWhereInput;

/** Egresos del período cargados por empleados (v225), para la vista de un empleado. */
export async function getEmployeeExpenses(period: CashPeriod, canSeeFinanceOnly = true): Promise<CashMovementRow[]> {
  const { start, end } = resolveCashPeriod(period);
  return findMovements(
    { type: "expense", createdAt: { gte: start, lt: end }, ...EMPLOYEE_AUTHORED_WHERE },
    { excludeAccountIds: await financeOnlyAccountIds(canSeeFinanceOnly) },
  );
}

/**
 * Índice del buscador de Caja. Admin: ingresos y egresos. Un empleado: los
 * ingresos y los egresos que cargaron empleados (v225).
 */
export async function getCashSearchIndex(
  includeExpenses: boolean,
  canSeeFinanceOnly = true,
): Promise<CashMovementRow[]> {
  const where: Prisma.CashMovementWhereInput = includeExpenses
    ? {}
    : { OR: [{ type: "income" }, { type: "expense", ...EMPLOYEE_AUTHORED_WHERE }] };
  return findMovements(where, {
    take: SEARCH_INDEX_LIMIT,
    excludeAccountIds: await financeOnlyAccountIds(canSeeFinanceOnly),
  });
}

export type RentalPickerOption = {
  id: string;
  clientName: string;
  bookingId: string | null;
  plate: string | null;
  /** Apodo del vehículo (si tiene) — se puede buscar por él, igual que por patente. */
  vehicleName: string | null;
  label: string;
  /**
   * Saldo pendiente (`computeRentalPayments`): Caja → +Ingreso lo precarga al
   * marcar el descuento opcional en efectivo (v212). Opcional: los otros
   * usos del buscador no lo necesitan.
   */
  balance?: number | null;
};

const RETURNED_VISIBILITY_DAYS = 5;

/**
 * Reservas candidatas para vincular a un movimiento de Caja: las que todavía
 * no se devolvieron (reserved/active) más las recién devueltas (finished),
 * ocultando las que ya pasaron `RETURNED_VISIBILITY_DAYS` días desde la
 * devolución. Orden: `updatedAt` desc — se actualiza al entregar y al
 * devolver (ver saveHandover/saveReturn), así que aproxima "últimos
 * entregados/devueltos primero" sin necesitar el timestamp real de la
 * inspección.
 */
export async function getRentalPickerOptions(): Promise<RentalPickerOption[]> {
  const returnedCutoff = new Date(Date.now() - RETURNED_VISIBILITY_DAYS * 24 * 60 * 60 * 1000);

  const rentals = await prisma.rental.findMany({
    where: {
      OR: [
        { status: { in: ["reserved", "active"] } },
        { status: "finished", updatedAt: { gte: returnedCutoff } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: 150,
    select: {
      id: true,
      clientName: true,
      startAt: true,
      ...WEB_ORDER_SELECT,
      pricing: true,
      bookingTotal: true,
      bookingPaid: true,
      vehicle: { select: { plate: true, name: true, brand: true, model: true } },
    },
  });

  // Reserva en dólares (v277): el pendiente se precarga en pesos, al dólar de precios de hoy.
  const fxToday = rentals.some((r) => isUsdPricing(r.pricing)) ? (await getPricingFx()).rate : null;

  return rentals.map((r) => {
    // También la orden de una reserva manual publicada en la web (v246): así se encuentra por número.
    const order = webOrderNumber(r);
    const bookingId = order != null ? String(order) : null;
    const payments = computeRentalPayments(r);
    const balance =
      payments.currency === "usd"
        ? payments.balance != null && fxToday
          ? Math.round(payments.balance * fxToday)
          : null
        : payments.balance;
    return {
      id: r.id,
      clientName: r.clientName,
      bookingId,
      plate: r.vehicle?.plate ?? null,
      vehicleName: r.vehicle?.name ?? null,
      balance,
      label: `${r.clientName} — ${r.vehicle ? vehicleDisplayName(r.vehicle) : "sin unidad"} (${formatDateInput(r.startAt)})${
        bookingId ? ` · #${bookingId}` : ""
      }`,
    };
  });
}

export type RoomBookingPickerOption = {
  id: string;
  guestName: string;
  roomName: string;
  label: string;
};

/**
 * Reservas de habitación candidatas para vincular a un movimiento de Caja —
 * mismo criterio que `getRentalPickerOptions`, adaptado a `RoomBooking`: no
 * canceladas, no bloqueos (no tiene sentido cobrarle a un bloqueo de
 * disponibilidad), ordenadas por fecha de entrada más reciente primero.
 */
export async function getRoomBookingPickerOptions(): Promise<RoomBookingPickerOption[]> {
  const bookings = await prisma.roomBooking.findMany({
    where: { status: "confirmed", isBlock: false },
    orderBy: { startDate: "desc" },
    take: 150,
    select: {
      id: true,
      guestName: true,
      externalLabel: true,
      isBlock: true,
      source: true,
      startDate: true,
      room: { select: { name: true } },
    },
  });

  return bookings.map((b) => {
    const guestName = bookingGuestLabel(b);
    return {
      id: b.id,
      guestName,
      roomName: b.room.name,
      label: `${guestName} — ${b.room.name} (${formatDateInput(b.startDate)})`,
    };
  });
}

/**
 * Traduce las líneas de pago anotadas en la entrega/devolución (medio de pago
 * real, con % de ajuste y nota) a filas de `CashMovement` — un ingreso por
 * línea, vinculado a la reserva (de auto o de habitación — nunca las dos).
 * Se usa dentro de la misma transacción de `saveHandover`/`saveReturn` (ver
 * esos archivos) y de `addRoomPayment` (habitaciones) para que la Caja quede
 * al día sin que el empleado tenga que anotarlo dos veces.
 */
export function paymentsToCashMovements(
  payments: RentalPayment[],
  opts: {
    rentalId?: string;
    roomBookingId?: string;
    createdById: string;
    createdByName: string;
    description: string;
  },
): Prisma.CashMovementCreateManyInput[] {
  // Ids generados acá (en vez de por la base) para que el llamador sepa qué
  // ingresos acaba de crear con un `createMany` (que no devuelve filas) y les
  // pueda generar su comisión — ver `syncCommission`.
  return payments.map((p) => ({
    id: randomUUID(),
    type: "income" as const,
    // El descuento opcional (ej. 10% por efectivo) explica por qué lo cobrado
    // es menos que lo que canceló del saldo de la reserva.
    description: p.discountPercent ? `${opts.description} (${p.discountPercent}% de descuento)` : opts.description,
    // Un pago en dólares entra a Caja en dólares (lo que realmente hay en mano),
    // no en su equivalente en pesos.
    amount: p.usdAmount != null ? paymentAdjustedAmount(p.usdAmount, p.adjustmentPercent) : p.adjustedAmount,
    currency: p.usdAmount != null ? ("usd" as const) : ("ars" as const),
    paymentMethodId: p.methodId ?? null,
    paymentMethodName: p.methodName,
    paymentMethodNote: p.note ?? null,
    needsConfirmation: p.unconfirmed ?? false,
    isGuarantee: p.isGuarantee ?? false,
    needsInvoice: p.needsInvoice ?? false,
    invoicingName: p.needsInvoice ? p.invoicingName ?? null : null,
    invoicingCuit: p.needsInvoice ? p.invoicingCuit ?? null : null,
    rentalId: opts.rentalId ?? null,
    roomBookingId: opts.roomBookingId ?? null,
    exchangeRate: p.exchangeRate ?? null,
    createdById: opts.createdById,
    createdByName: opts.createdByName,
  }));
}

export type CashMovementFieldChange = FieldChange;

export type DeletedCashMovementRow = {
  id: string;
  reason: string;
  deletedByName: string;
  movementDescription: string;
  movementAmount: number;
  movementCurrency: Currency;
  movementType: "income" | "expense";
  createdAt: Date;
};

/**
 * Movimientos de Caja (Ingreso/Egreso) eliminados dentro del período visible
 * (por fecha del borrado). Solo borrados — una edición normal ya se muestra
 * en el lugar mismo del movimiento (ver `lastEditedByName`/`lastEditedAt` en
 * `CashMovementRow`, dentro del modal de `MovementRow`); un borrado, en
 * cambio, hace desaparecer la fila del listado, así que necesita este lugar
 * aparte para poder verlo. Excluye deudas de proveedor (`type: "debt"`) —
 * esas viven en la pestaña Cuentas corrientes, no acá.
 */
export async function getDeletedCashMovements(period: CashPeriod): Promise<DeletedCashMovementRow[]> {
  const { start, end } = resolveCashPeriod(period);
  const rows = await prisma.cashMovementEdit.findMany({
    where: {
      action: "deleted",
      createdAt: { gte: start, lt: end },
      cashMovement: { type: { in: ["income", "expense"] } },
    },
    include: {
      cashMovement: { select: { description: true, amount: true, currency: true, type: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => {
    const changes = (r.changes as CashMovementFieldChange[] | null) ?? null;
    return {
      id: r.id,
      reason: changes?.find((c) => c.field === "Motivo")?.to ?? "—",
      deletedByName: r.editedByName ?? "—",
      movementDescription: r.cashMovement.description,
      movementAmount: Number(r.cashMovement.amount),
      movementCurrency: r.cashMovement.currency,
      movementType: r.cashMovement.type as "income" | "expense",
      createdAt: r.createdAt,
    };
  });
}

export type OwnAccountBalance = {
  id: string;
  name: string;
  balance: CurrencyTotals;
  /** Otras cuentas reales de la misma entidad agrupadas acá (ver `PaymentMethod.parentId`). */
  subaccounts: { id: string; name: string }[];
  /** Ingresos/egresos de ESTE mes (hora Mendoza) — informativo, en la tarjeta. */
  monthIncome: CurrencyTotals;
  monthExpense: CurrencyTotals;
  /**
   * Cuánto de `balance` está en fondos de inversión (ver
   * `PaymentMethod.hasInvestmentFunds`) — null si la cuenta no tiene el flag
   * activo. `balance` ya incluye esta plata (es solo una etiqueta, no resta
   * el saldo real de Caja); `balance` menos esto es lo líquido "en cuenta".
   */
  investedBalance: CurrencyTotals | null;
  /**
   * Todo el saldo rinde, sin un fondo aparte (ver
   * `PaymentMethod.yieldsOnBalance`, v191): sus rendimientos suman a
   * `balance` como los de un fondo, pero no hay `investedBalance`.
   */
  yieldsOnBalance: boolean;
  /**
   * Garantías activas tomadas en esta cuenta (ver `RentalPayment.isGuarantee`)
   * — plata real sentada en la cuenta, todavía sin devolver/cobrar. `balance`
   * ya la incluye (es la misma fila de ingreso que cualquier otra); esto es
   * solo la etiqueta para poder mostrarla aparte y que la cuenta "cierre"
   * contra lo que se ve en Movimientos/el ledger mensual (que la excluyen a
   * propósito, ver `findMovements`). Nunca null — 0/0 si no hay ninguna activa.
   */
  guaranteeBalance: CurrencyTotals;
  /**
   * Cheques diferidos (v205) cuya fecha de cobro todavía no llegó, con sus
   * comisiones: **no** están en `balance` (el banco no los debitó). El saldo
   * proyectado es `balance` menos esto. 0/0 si no hay ninguno.
   */
  pendingChecks: CurrencyTotals;
  pendingCheckCount: number;
  /** Visible solo para Finanzas/Socio/propietario — ver `PaymentMethod.financeOnly`. */
  financeOnly: boolean;
};

/**
 * Saldo actual de cada cuenta propia (Efectivo, banco, Mercado Pago, etc.),
 * agrupado por cuenta principal — histórico completo, no por período: es
 * "cuánta plata entró y salió por esta cuenta desde siempre", no un corte
 * puntual. A diferencia de `getThirdPartyBalances`, acá no hace falta mirar
 * `recipientPaymentMethodId` ni el tipo `debt`: el Destino de un Egreso nunca
 * es una cuenta propia (ver `CashMovementForm`/`createCashMovement`), así que
 * solo entra plata por un Ingreso con esta cuenta como medio y sale por un
 * Egreso con esta cuenta como Origen. Suma también `PaymentMethod.balanceAdjustment{Ars,Usd}` — corrección
 * manual que no pasa por ningún movimiento (ver comentario en el schema), y
 * los ajustes vigentes de arqueo/conciliación (`CashCount.adjustment*`, v157).
 * Info sensible (posición de plata real) — solo para admin, mismo criterio
 * que la Caja fuerte.
 */
export async function getOwnAccountBalances(canSeeFinanceOnly = true): Promise<OwnAccountBalance[]> {
  const resolved = await resolveToPrincipal("own", canSeeFinanceOnly);
  const { resolve, memberIds } = resolved;
  // Las cuentas Bitcoin van aparte (`getBitcoinAccountBalances`): su saldo es
  // en BTC y no forma parte de la plata disponible.
  const principals = resolved.principals.filter((p) => !p.isBitcoin);
  if (principals.length === 0) return [];

  const fundAccountIds = principals.filter((p) => p.hasInvestmentFunds).map((p) => p.id);
  const monthRange = monthRangeUtc(currentMonth());
  const now = new Date();
  const [income, expense, transfers, monthIncomeRows, monthExpenseRows, fundRows, guaranteeRows, adjustments, pendingRows] = await Promise.all([
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency"],
      // Sin el ingreso de lo retenido de una garantía: ya está en toma − devolución (v199).
      where: {
        type: "income",
        deletedAt: null,
        paymentMethodId: { in: memberIds },
        ...BALANCE_MOVEMENT_WHERE,
        AND: [debitedWhere(now)],
      },
      _sum: { amount: true },
    }),
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency"],
      // Un cheque diferido resta recién en su fecha de cobro (v205).
      where: { type: "expense", deletedAt: null, paymentMethodId: { in: memberIds }, AND: [debitedWhere(now)] },
      _sum: { amount: true },
    }),
    prisma.accountTransfer.findMany({ where: { deletedAt: null } }),
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency"],
      where: {
        type: "income",
        deletedAt: null,
        paymentMethodId: { in: memberIds },
        createdAt: { gte: monthRange.start, lt: monthRange.end },
      },
      _sum: { amount: true },
    }),
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency"],
      where: {
        type: "expense",
        deletedAt: null,
        paymentMethodId: { in: memberIds },
        createdAt: { gte: monthRange.start, lt: monthRange.end },
      },
      _sum: { amount: true },
    }),
    fundAccountIds.length > 0
      ? prisma.fundMovement.findMany({
          where: { paymentMethodId: { in: fundAccountIds }, deletedAt: null },
          select: { paymentMethodId: true, type: true, amount: true, currency: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency"],
      where: {
        type: "income",
        isGuarantee: true,
        guaranteeResolvedAt: null,
        deletedAt: null,
        paymentMethodId: { in: memberIds },
      },
      _sum: { amount: true },
    }),
    getAdjustmentEvents(memberIds),
    // Cheques diferidos (y sus comisiones) que el banco todavía no debitó.
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency", "isCheck"],
      where: { type: "expense", deletedAt: null, paymentMethodId: { in: memberIds }, ...pendingDebitWhere(now) },
      _sum: { amount: true },
      _count: { _all: true },
    }),
  ]);

  const balances = new Map(principals.map((p) => [p.id, emptyCurrencyTotals()]));
  for (const row of income) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && balances.get(principalId);
    if (totals) totals[row.currency] += Number(row._sum.amount ?? 0);
  }
  for (const row of expense) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && balances.get(principalId);
    if (totals) totals[row.currency] -= Number(row._sum.amount ?? 0);
  }
  // Traspasos entre cuentas: no son ingreso ni egreso, solo mueven saldo.
  applyTransfersToBalances(
    balances,
    resolve,
    transfers.map((t) => ({
      fromAccountId: t.fromAccountId,
      fromAmount: Number(t.fromAmount),
      fromCurrency: t.fromCurrency,
      toAccountId: t.toAccountId,
      toAmount: Number(t.toAmount),
      toCurrency: t.toCurrency,
    })),
  );
  // Ajuste manual (no es traspaso ni movimiento — ver comentario en el schema).
  for (const p of principals) {
    const totals = balances.get(p.id)!;
    totals.ars += p.balanceAdjustment.ars;
    totals.usd += p.balanceAdjustment.usd;
  }
  // Ajustes de arqueo/conciliación (v157): lo contado pasa a ser el saldo.
  for (const a of adjustments) {
    const principalId = resolve.get(a.paymentMethodId);
    const totals = principalId && balances.get(principalId);
    if (!totals) continue;
    totals.ars += a.ars;
    totals.usd += a.usd;
  }

  const monthIncome = new Map(principals.map((p) => [p.id, emptyCurrencyTotals()]));
  const monthExpense = new Map(principals.map((p) => [p.id, emptyCurrencyTotals()]));
  for (const row of monthIncomeRows) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && monthIncome.get(principalId);
    if (totals) totals[row.currency] += Number(row._sum.amount ?? 0);
  }
  for (const row of monthExpenseRows) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && monthExpense.get(principalId);
    if (totals) totals[row.currency] += Number(row._sum.amount ?? 0);
  }

  // Fondos de inversión (ver `PaymentMethod.hasInvestmentFunds`) — solo
  // tienen sentido en la cuenta principal (`createFundMovement` los rechaza
  // en cualquier otra), así que no hace falta resolver contra `resolve`.
  const fundMovementsByAccount = new Map<string, Parameters<typeof fundBalance>[0]>();
  for (const row of fundRows) {
    const list = fundMovementsByAccount.get(row.paymentMethodId) ?? [];
    list.push({ type: row.type, amount: Number(row.amount), currency: row.currency, createdAt: row.createdAt });
    fundMovementsByAccount.set(row.paymentMethodId, list);
  }

  const guaranteeBalances = new Map(principals.map((p) => [p.id, emptyCurrencyTotals()]));
  for (const row of guaranteeRows) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && guaranteeBalances.get(principalId);
    if (totals) totals[row.currency] += Number(row._sum.amount ?? 0);
  }

  const pendingChecks = new Map(principals.map((p) => [p.id, emptyCurrencyTotals()]));
  const pendingCounts = new Map<string, number>();
  for (const row of pendingRows) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && pendingChecks.get(principalId);
    if (!principalId || !totals) continue;
    totals[row.currency] += Number(row._sum.amount ?? 0);
    // Cuenta cheques, no sus comisiones (que sí suman al monto pendiente).
    if (row.isCheck) pendingCounts.set(principalId, (pendingCounts.get(principalId) ?? 0) + row._count._all);
  }

  return principals.map((p) => ({
    id: p.id,
    name: p.name,
    balance: balances.get(p.id)!,
    subaccounts: p.subaccounts,
    monthIncome: monthIncome.get(p.id)!,
    monthExpense: monthExpense.get(p.id)!,
    investedBalance: p.hasInvestmentFunds ? fundBalance(fundMovementsByAccount.get(p.id) ?? []) : null,
    yieldsOnBalance: p.yieldsOnBalance,
    guaranteeBalance: guaranteeBalances.get(p.id)!,
    pendingChecks: pendingChecks.get(p.id)!,
    pendingCheckCount: pendingCounts.get(p.id) ?? 0,
    financeOnly: p.financeOnly,
  }));
}

export type BitcoinAccountBalance = BitcoinBalance & {
  id: string;
  name: string;
  subaccounts: { id: string; name: string }[];
  financeOnly: boolean;
};

/**
 * Saldo en BTC de cada cuenta Bitcoin (ver `PaymentMethod.isBitcoin`), solo
 * a partir de los traspasos (la única forma de moverla) más el ajuste
 * inicial en BTC.
 * Va separado de `getOwnAccountBalances` a propósito: no es plata disponible
 * y no se suma al saldo total de Saldos. Mismo criterio de acceso (admin, y
 * las de Finanzas solo para quien tiene ese acceso).
 */
export async function getBitcoinAccountBalances(canSeeFinanceOnly = true): Promise<BitcoinAccountBalance[]> {
  const { principals, resolve } = await resolveToPrincipal("own", canSeeFinanceOnly);
  const bitcoin = principals.filter((p) => p.isBitcoin);
  if (bitcoin.length === 0) return [];
  const transfers = await prisma.accountTransfer.findMany({ where: { deletedAt: null } });
  const balances = bitcoinBalances(
    bitcoin.map((p) => p.id),
    resolve,
    transfers.map((t) => ({
      fromAccountId: t.fromAccountId,
      fromAmount: Number(t.fromAmount),
      fromCurrency: t.fromCurrency,
      toAccountId: t.toAccountId,
      toAmount: Number(t.toAmount),
      toCurrency: t.toCurrency,
    })),
  );
  return bitcoin.map((p) => {
    const b = balances.get(p.id)!;
    // Ajuste manual: BTC que ya había en la cuenta; los ARS/USD del ajuste
    // cuentan como lo aportado al principio (ver comentario en el schema).
    return {
      id: p.id,
      name: p.name,
      subaccounts: p.subaccounts.map((s) => ({ id: s.id, name: s.name })),
      financeOnly: p.financeOnly,
      btc: b.btc + p.balanceAdjustmentBtc,
      netContributed: {
        ars: b.netContributed.ars + p.balanceAdjustment.ars,
        usd: b.netContributed.usd + p.balanceAdjustment.usd,
      },
    };
  });
}

/**
 * Historial completo de una cuenta propia — principal + sus subcuentas,
 * ingresos y egresos con esa cuenta como medio, más reciente primero. Mismo
 * criterio que `getThirdPartyLedger` pero reusando `findMovements` (ya
 * excluye `debt` y `deletedAt`).
 */
export async function getOwnAccountLedger(accountId: string): Promise<CashMovementRow[]> {
  const members = await prisma.paymentMethod.findMany({
    where: { OR: [{ id: accountId }, { parentId: accountId }] },
    select: { id: true },
  });
  return findMovements({ paymentMethodId: { in: members.map((m) => m.id) } });
}

/**
 * Evolución del saldo de una cuenta propia (gráfico de Saldos → cuenta) —
 * reconstruida día a día o semana a semana, igual criterio que
 * `getOwnAccountBalances` (ingresos, egresos, traspasos y el ajuste manual
 * constante), pero sin snapshot guardado: no hay "saldo de cada día" en la
 * base, así que se recalcula de los eventos cada vez. Trae el historial
 * completo hasta `now` (no solo la ventana pedida) porque `buildBalanceHistory`
 * necesita los eventos anteriores para arrancar el primer punto con el saldo
 * real, no desde cero.
 */
export async function getOwnAccountBalanceHistory(
  accountId: string,
  period: BalanceHistoryPeriod,
  granularity: BalanceHistoryGranularity,
  now: Date = new Date(),
): Promise<BalancePoint[]> {
  const members = await prisma.paymentMethod.findMany({
    where: { OR: [{ id: accountId }, { parentId: accountId }] },
    select: {
      id: true,
      balanceAdjustmentArs: true,
      balanceAdjustmentUsd: true,
      balanceAdjustmentBtc: true,
      isBitcoin: true,
    },
  });
  if (members.length === 0) return [];
  const memberIds = members.map((m) => m.id);
  const principal = members.find((m) => m.id === accountId) ?? members[0];
  // En una cuenta Bitcoin el ajuste ARS/USD es lo aportado, no saldo: solo
  // cuenta el ajuste en BTC (ver `getBitcoinAccountBalances`).
  const adjustment = principal.isBitcoin
    ? { ars: 0, usd: 0, btc: Number(principal.balanceAdjustmentBtc) }
    : { ars: Number(principal.balanceAdjustmentArs), usd: Number(principal.balanceAdjustmentUsd) };

  const [movements, transfersOut, transfersIn, adjustments] = await Promise.all([
    prisma.cashMovement.findMany({
      where: {
        paymentMethodId: { in: memberIds },
        deletedAt: null,
        type: { in: ["income", "expense"] },
        // Cada movimiento en la fecha en que movió el saldo: un cheque
        // diferido, en la de cobro (v205).
        OR: [
          { debitDate: null, createdAt: { lte: now } },
          { debitDate: { lte: now } },
        ],
        ...BALANCE_MOVEMENT_WHERE,
      },
      select: { type: true, amount: true, currency: true, createdAt: true, debitDate: true },
    }),
    prisma.accountTransfer.findMany({
      where: { fromAccountId: { in: memberIds }, deletedAt: null, createdAt: { lte: now } },
      select: { fromAmount: true, fromCurrency: true, createdAt: true },
    }),
    prisma.accountTransfer.findMany({
      where: { toAccountId: { in: memberIds }, deletedAt: null, createdAt: { lte: now } },
      select: { toAmount: true, toCurrency: true, createdAt: true },
    }),
    principal.isBitcoin ? Promise.resolve([]) : getAdjustmentEvents(memberIds, now),
  ]);

  const events: BalanceEvent[] = [
    ...movements.map((m) => {
      const signed = (m.type === "income" ? 1 : -1) * Number(m.amount);
      return { date: balanceDate(m), ars: m.currency === "ars" ? signed : 0, usd: m.currency === "usd" ? signed : 0 };
    }),
    ...transfersOut.map((t) => ({
      date: t.createdAt,
      ars: t.fromCurrency === "ars" ? -Number(t.fromAmount) : 0,
      usd: t.fromCurrency === "usd" ? -Number(t.fromAmount) : 0,
      btc: t.fromCurrency === "btc" ? -Number(t.fromAmount) : 0,
    })),
    ...transfersIn.map((t) => ({
      date: t.createdAt,
      ars: t.toCurrency === "ars" ? Number(t.toAmount) : 0,
      usd: t.toCurrency === "usd" ? Number(t.toAmount) : 0,
      btc: t.toCurrency === "btc" ? Number(t.toAmount) : 0,
    })),
    ...adjustments.map((a) => ({ date: a.date, ars: a.ars, usd: a.usd })),
  ];

  const from = balanceHistoryFrom(now, balanceHistoryPeriodDays(period));
  return buildBalanceHistory(events, adjustment, from, now, granularity);
}

/**
 * Evolución del saldo TOTAL de todas las cuentas propias + la Caja fuerte
 * (gráfico "Evolución del saldo total" en Saldos, arriba de la grilla de
 * cuentas) — mismo mecanismo que `getOwnAccountBalanceHistory`, pero sin
 * acotar a una cuenta: todo ingreso/egreso de cualquier cuenta propia, los
 * movimientos viejos de la Caja fuerte (`SafeMovement`, con fecha propia —
 * a diferencia de `getLegacySafeBalance`, que solo da el total de siempre) y
 * TODOS los traspasos, sin filtrar por cuenta. Un traspaso ("Mover entre
 * cuentas") siempre es entre una cuenta propia y/o la Caja fuerte, nunca una
 * cuenta ajena (ver `createAccountTransfer`), así que las dos puntas de
 * cualquier traspaso ya caen dentro de este total: uno entre dos cuentas en
 * la misma moneda se cancela solo (es mover plata de un bolsillo a otro),
 * mientras que uno con cambio de moneda sí mueve el total de cada moneda por
 * separado — es un cambio real de composición, no ruido.
 */
export async function getTotalOwnBalanceHistory(
  period: BalanceHistoryPeriod,
  granularity: BalanceHistoryGranularity,
  now: Date = new Date(),
  canSeeFinanceOnly = true,
): Promise<BalancePoint[]> {
  const { principals, resolve, memberIds } = await resolveToPrincipal("own", canSeeFinanceOnly);

  // El ajuste ARS/USD de una cuenta Bitcoin no es saldo disponible (ver
  // `getBitcoinAccountBalances`); sus traspasos sí: comprar BTC baja el total.
  // Su ajuste en BTC va a la serie `btc`, que solo suma las cuentas Bitcoin
  // que quien mira puede ver (`resolveToPrincipal` ya filtra las de Finanzas).
  const bitcoinPrincipals = new Set(principals.filter((p) => p.isBitcoin).map((p) => p.id));
  const isVisibleBitcoin = (accountId: string | null) =>
    accountId !== null && bitcoinPrincipals.has(resolve.get(accountId) ?? "");
  const adjustment = principals.reduce(
    (acc, p) =>
      p.isBitcoin
        ? { ...acc, btc: acc.btc + p.balanceAdjustmentBtc }
        : { ars: acc.ars + p.balanceAdjustment.ars, usd: acc.usd + p.balanceAdjustment.usd, btc: acc.btc },
    { ars: 0, usd: 0, btc: 0 },
  );

  const nonBitcoinMemberIds = memberIds.filter((id) => !bitcoinPrincipals.has(resolve.get(id) ?? ""));
  const [movements, transfers, safeMovements, adjustments] = await Promise.all([
    prisma.cashMovement.findMany({
      where: {
        paymentMethodId: { in: memberIds },
        deletedAt: null,
        type: { in: ["income", "expense"] },
        // Cada movimiento en la fecha en que movió el saldo: un cheque
        // diferido, en la de cobro (v205).
        OR: [
          { debitDate: null, createdAt: { lte: now } },
          { debitDate: { lte: now } },
        ],
        ...BALANCE_MOVEMENT_WHERE,
      },
      select: { type: true, amount: true, currency: true, createdAt: true, debitDate: true },
    }),
    prisma.accountTransfer.findMany({
      where: { deletedAt: null, createdAt: { lte: now } },
      select: {
        fromAccountId: true,
        fromAmount: true,
        fromCurrency: true,
        toAccountId: true,
        toAmount: true,
        toCurrency: true,
        createdAt: true,
      },
    }),
    prisma.safeMovement.findMany({
      where: { deletedAt: null, createdAt: { lte: now } },
      select: { type: true, amount: true, currency: true, createdAt: true },
    }),
    getAdjustmentEvents(nonBitcoinMemberIds, now),
  ]);

  const events: BalanceEvent[] = [
    ...movements.map((m) => {
      const signed = (m.type === "income" ? 1 : -1) * Number(m.amount);
      return { date: balanceDate(m), ars: m.currency === "ars" ? signed : 0, usd: m.currency === "usd" ? signed : 0 };
    }),
    ...transfers.flatMap((t) => [
      {
        date: t.createdAt,
        ars: t.fromCurrency === "ars" ? -Number(t.fromAmount) : 0,
        usd: t.fromCurrency === "usd" ? -Number(t.fromAmount) : 0,
        btc: t.fromCurrency === "btc" && isVisibleBitcoin(t.fromAccountId) ? -Number(t.fromAmount) : 0,
      },
      {
        date: t.createdAt,
        ars: t.toCurrency === "ars" ? Number(t.toAmount) : 0,
        usd: t.toCurrency === "usd" ? Number(t.toAmount) : 0,
        btc: t.toCurrency === "btc" && isVisibleBitcoin(t.toAccountId) ? Number(t.toAmount) : 0,
      },
    ]),
    ...safeMovements.map((m) => {
      const signed = (m.type === "deposit" ? 1 : -1) * Number(m.amount);
      return { date: m.createdAt, ars: m.currency === "ars" ? signed : 0, usd: m.currency === "usd" ? signed : 0 };
    }),
    ...adjustments.map((a) => ({ date: a.date, ars: a.ars, usd: a.usd })),
  ];

  const from = balanceHistoryFrom(now, balanceHistoryPeriodDays(period));
  return buildBalanceHistory(events, adjustment, from, now, granularity);
}

export type CashChangeRequestItem = CashChangeRequestView & {
  movement: {
    id: string;
    type: "income" | "expense";
    description: string;
    amount: number;
    currency: Currency;
    paymentMethodName: string;
    createdAt: Date;
    deleted: boolean;
  };
};

const CHANGE_REQUEST_MOVEMENT_SELECT = {
  id: true,
  type: true,
  description: true,
  amount: true,
  currency: true,
  paymentMethodName: true,
  paymentMethodId: true,
  recipientPaymentMethodId: true,
  createdAt: true,
  deletedAt: true,
} satisfies Prisma.CashMovementSelect;

/** Estados que lista el historial de pedidos de cambio (v224). */
export type ChangeRequestHistoryStatus = "approved" | "rejected" | "cancelled";

/** Cuántos pedidos resueltos muestra el historial (los más recientes). */
export const CHANGE_REQUEST_HISTORY_LIMIT = 300;

/**
 * Pedidos de cambio de empleados. Para quien aprueba (`scope: "pending"`): todos
 * los pendientes. Para un empleado (`scope: { requestedById }`): los suyos
 * pendientes y los resueltos en los últimos 14 días. Historial (`scope:
 * { history }`, v224, solo admin): los resueltos con esos estados, del último
 * resuelto para atrás, con quién lo aprobó o rechazó. Quien no ve las cuentas
 * de Finanzas tampoco ve pedidos sobre movimientos de esas cuentas.
 */
export async function getCashChangeRequests(
  scope: "pending" | { requestedById: string } | { history: ChangeRequestHistoryStatus[] },
  canSeeFinanceOnly: boolean,
): Promise<CashChangeRequestItem[]> {
  const hidden = await financeOnlyAccountIds(canSeeFinanceOnly);
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const history = typeof scope === "object" && "history" in scope ? scope.history : null;
  const rows = await prisma.cashMovementChangeRequest.findMany({
    where:
      scope === "pending"
        ? { status: "pending", cashMovement: { deletedAt: null } }
        : history
          ? { status: { in: history } }
          : {
              requestedById: (scope as { requestedById: string }).requestedById,
              OR: [{ status: "pending" }, { resolvedAt: { gte: since }, status: { not: "cancelled" } }],
            },
    include: { cashMovement: { select: CHANGE_REQUEST_MOVEMENT_SELECT } },
    orderBy: history ? [{ resolvedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }] : { createdAt: scope === "pending" ? "asc" : "desc" },
    take: history ? CHANGE_REQUEST_HISTORY_LIMIT : 100,
  });
  return rows
    .filter(
      (r) =>
        !hidden.includes(r.cashMovement.paymentMethodId ?? "") &&
        !hidden.includes(r.cashMovement.recipientPaymentMethodId ?? ""),
    )
    .map((r) => ({
      ...toChangeRequestView(r),
      movement: {
        id: r.cashMovement.id,
        type: r.cashMovement.type as "income" | "expense",
        description: r.cashMovement.description,
        amount: Number(r.cashMovement.amount),
        currency: r.cashMovement.currency,
        paymentMethodName: r.cashMovement.paymentMethodName,
        createdAt: r.cashMovement.createdAt,
        deleted: r.cashMovement.deletedAt != null,
      },
    }));
}

/** Cantidad de pedidos pendientes, para el contador de "Caja" en el menú de quien aprueba. */
export async function countPendingCashChangeRequests(canSeeFinanceOnly: boolean): Promise<number> {
  return (await getCashChangeRequests("pending", canSeeFinanceOnly)).length;
}
