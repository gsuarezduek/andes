import "server-only";
import type { PaymentMethodOwnership } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AUTO_IMPORT_CREATOR_LABEL } from "@/lib/cash";
import { emptyCurrencyTotals, type Currency, type CurrencyTotals } from "@/lib/currency";
import { phoneVariants } from "@/lib/whatsapp/phone";

/**
 * Cuenta corriente genérica para una cuenta ajena (proveedor o asociado) —
 * usada por `providers.ts` y `associates.ts`, que solo fijan `ownership`.
 * Mismo mecanismo para los dos: `debt` (alguien pagó/hizo algo que le
 * correspondía a la empresa, sin que se le devuelva en el momento) suma al
 * saldo; `income` (el cliente le pagó directo) y `expense` (la empresa le
 * pagó) lo saldan. Positivo = le debemos; negativo = a favor nuestro.
 */
export type ThirdPartyBalance = {
  id: string;
  name: string;
  /** La cuenta principal exige aclarar "¿a dónde fue?" al usarla (`PaymentMethod.requiresNote`). */
  requiresNote: boolean;
  balance: CurrencyTotals;
  /** Otras cuentas reales de esta misma entidad (ver `PaymentMethod.parentId`)
   *  — para poder elegir por cuál cargar un movimiento puntual sin perder esa
   *  info, aunque el saldo ya viene sumado entre todas. Incluye las
   *  desactivadas (siguen sumando al saldo): lo que ofrezca elegir una cuenta
   *  filtra por `active`. */
  subaccounts: { id: string; name: string; requiresNote: boolean; reference: string | null; active: boolean }[];
  /** Datos para pagarle (`PaymentMethod.reference`: alias, CBU…) de la cuenta
   *  principal — se muestran en su página y en "+ Pago" (cada subcuenta trae el suyo). */
  reference: string | null;
  /** Conversación de WhatsApp encontrada para `PaymentMethod.whatsappPhone`
   *  (cruce best-effort por teléfono) — null si no hay teléfono cargado, o si
   *  todavía no existe ninguna conversación con ese número. */
  whatsappConversationId: string | null;
  /** Categoría del gasto de la cuenta principal (`PaymentMethod.accountExpenseCategoryId`) — se precarga en "+ Pago". */
  expenseCategoryId: string | null;
};

/** Solo dígitos, para comparar dos teléfonos sin importar "+"/espacios/guiones. */
function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "");
}

/**
 * Resuelve cada teléfono de `PaymentMethod.whatsappPhone` a la conversación
 * de WhatsApp existente que más probablemente sea esa persona — mismo cruce
 * best-effort que `findRelatedRentals` (Rental↔Customer), reusando
 * `phoneVariants` para tolerar cómo se haya tipeado el número acá vs. el
 * E.164 real que manda Meta.
 */
async function resolveWhatsappConversationIds(phones: (string | null)[]): Promise<Map<string, string>> {
  const withPhone = [...new Set(phones.filter((p): p is string => Boolean(p)))];
  if (withPhone.length === 0) return new Map();

  const conversations = await prisma.whatsAppConversation.findMany({ select: { id: true, phoneE164: true } });
  const byDigits = new Map(conversations.map((c) => [digitsOnly(c.phoneE164), c.id]));

  const result = new Map<string, string>();
  for (const phone of withPhone) {
    const match = phoneVariants(phone)
      .map(digitsOnly)
      .map((d) => byDigits.get(d))
      .find((id): id is string => Boolean(id));
    if (match) result.set(phone, match);
  }
  return result;
}

/**
 * Mapa cuenta → cuenta principal del grupo (una cuenta principal se mapea a
 * sí misma). Varias cuentas reales de la misma entidad (`PaymentMethod.parentId`)
 * se agrupan bajo su principal para que los cálculos no queden partidos por
 * cuenta — ver comentario en el schema. Exportada: también la reusa
 * `getOwnAccountBalances` (`cash.ts`) para el mismo agrupado, con
 * `ownership: "own"`.
 */
export async function resolveToPrincipal(
  ownership: PaymentMethodOwnership,
  /** Solo tiene efecto en `ownership: "own"` — ver `PaymentMethod.financeOnly`. */
  canSeeFinanceOnly = true,
): Promise<{
  principals: {
    id: string;
    name: string;
    requiresNote: boolean;
    whatsappPhone: string | null;
    subaccounts: { id: string; name: string; requiresNote: boolean; reference: string | null; active: boolean }[];
    // Alias/CBU para pagarle (`PaymentMethod.reference`).
    reference: string | null;
    // Ajuste manual de saldo (solo tiene sentido en `own`, ver comentario en
    // el schema) — 0 en cualquier otra cuenta.
    balanceAdjustment: CurrencyTotals;
    // Fondos de inversión (solo tiene sentido en `own`, ver comentario en el
    // schema) — false en cualquier otra cuenta.
    hasInvestmentFunds: boolean;
    // Todo el saldo rinde (v191, solo `own`) — false en cualquier otra cuenta.
    yieldsOnBalance: boolean;
    // Visible solo para Finanzas/Socio/propietario (solo tiene sentido
    // en `own`, ver comentario en el schema) — false en cualquier otra cuenta.
    financeOnly: boolean;
    // Cuenta en bitcoins (solo tiene sentido en `own`, ver comentario en el
    // schema) — false en cualquier otra cuenta.
    isBitcoin: boolean;
    // BTC iniciales de una cuenta Bitcoin (ver `balanceAdjustmentBtc` en el
    // schema) — 0 en cualquier otra.
    balanceAdjustmentBtc: number;
    // Categoría del gasto (solo cuentas corrientes) — null en cualquier otra.
    accountExpenseCategoryId: string | null;
  }[];
  resolve: Map<string, string>;
  memberIds: string[];
}> {
  const accounts = await prisma.paymentMethod.findMany({
    where: { ownership, ...(ownership === "own" && !canSeeFinanceOnly ? { financeOnly: false } : {}) },
    orderBy: { ordering: "asc" },
    select: {
      id: true,
      name: true,
      parentId: true,
      active: true,
      requiresNote: true,
      reference: true,
      whatsappPhone: true,
      balanceAdjustmentArs: true,
      balanceAdjustmentUsd: true,
      hasInvestmentFunds: true,
      yieldsOnBalance: true,
      financeOnly: true,
      isBitcoin: true,
      balanceAdjustmentBtc: true,
      accountExpenseCategoryId: true,
    },
  });
  const resolve = new Map<string, string>();
  for (const a of accounts) resolve.set(a.id, a.parentId ?? a.id);
  const principals = accounts
    .filter((a) => a.parentId === null && a.active)
    .map((p) => ({
      id: p.id,
      name: p.name,
      requiresNote: p.requiresNote,
      whatsappPhone: p.whatsappPhone,
      subaccounts: accounts
        .filter((a) => a.parentId === p.id)
        .map((a) => ({
          id: a.id,
          name: a.name,
          requiresNote: a.requiresNote,
          reference: a.reference,
          active: a.active,
        })),
      reference: p.reference,
      balanceAdjustment: { ars: Number(p.balanceAdjustmentArs), usd: Number(p.balanceAdjustmentUsd) },
      hasInvestmentFunds: p.hasInvestmentFunds,
      yieldsOnBalance: p.yieldsOnBalance,
      financeOnly: p.financeOnly,
      isBitcoin: p.isBitcoin,
      balanceAdjustmentBtc: Number(p.balanceAdjustmentBtc),
      accountExpenseCategoryId: p.accountExpenseCategoryId,
    }));
  return { principals, resolve, memberIds: accounts.map((a) => a.id) };
}

/**
 * Saldo de cuenta corriente de cada cuenta ajena de este `ownership`, solo
 * cuentas principales (las subcuentas se suman ahí), histórico completo — es
 * "cuánto se debe hoy", no un corte por período. Suma también
 * `PaymentMethod.balanceAdjustment{Ars,Usd}` — corrección manual que no pasa
 * por ningún movimiento (ver comentario en el schema; mismo mecanismo que
 * `getOwnAccountBalances`). Info operativa, visible para cualquier rol.
 */
export async function getThirdPartyBalances(ownership: PaymentMethodOwnership): Promise<ThirdPartyBalance[]> {
  const { principals, resolve, memberIds } = await resolveToPrincipal(ownership);
  if (principals.length === 0) return [];

  const [debts, clientPayments, companyPayments, offsets] = await Promise.all([
    prisma.cashMovement.groupBy({
      by: ["recipientPaymentMethodId", "currency"],
      where: { type: "debt", deletedAt: null, recipientPaymentMethodId: { in: memberIds } },
      _sum: { amount: true },
    }),
    prisma.cashMovement.groupBy({
      by: ["paymentMethodId", "currency"],
      where: { type: "income", deletedAt: null, paymentMethodId: { in: memberIds } },
      _sum: { amount: true },
    }),
    prisma.cashMovement.groupBy({
      by: ["recipientPaymentMethodId", "currency"],
      where: { type: "expense", deletedAt: null, recipientPaymentMethodId: { in: memberIds } },
      _sum: { amount: true },
    }),
    // Compensación: pago a esta cuenta saldado con una deuda a otra (sin caja).
    prisma.cashMovement.groupBy({
      by: ["recipientPaymentMethodId", "currency"],
      where: { type: "offset", deletedAt: null, recipientPaymentMethodId: { in: memberIds } },
      _sum: { amount: true },
    }),
  ]);

  const balances = new Map(principals.map((p) => [p.id, emptyCurrencyTotals()]));
  for (const row of debts) {
    const principalId = row.recipientPaymentMethodId && resolve.get(row.recipientPaymentMethodId);
    const totals = principalId && balances.get(principalId);
    if (totals) totals[row.currency] += Number(row._sum.amount ?? 0);
  }
  for (const row of clientPayments) {
    const principalId = row.paymentMethodId && resolve.get(row.paymentMethodId);
    const totals = principalId && balances.get(principalId);
    if (totals) totals[row.currency] -= Number(row._sum.amount ?? 0);
  }
  for (const row of [...companyPayments, ...offsets]) {
    const principalId = row.recipientPaymentMethodId && resolve.get(row.recipientPaymentMethodId);
    const totals = principalId && balances.get(principalId);
    if (totals) totals[row.currency] -= Number(row._sum.amount ?? 0);
  }
  // Ajuste manual (no es un movimiento — ver comentario en el schema).
  for (const p of principals) {
    const totals = balances.get(p.id)!;
    totals.ars += p.balanceAdjustment.ars;
    totals.usd += p.balanceAdjustment.usd;
  }

  const conversationByPhone = await resolveWhatsappConversationIds(principals.map((p) => p.whatsappPhone));

  return principals.map((p) => ({
    id: p.id,
    name: p.name,
    requiresNote: p.requiresNote,
    balance: balances.get(p.id)!,
    subaccounts: p.subaccounts,
    reference: p.reference,
    whatsappConversationId: p.whatsappPhone ? (conversationByPhone.get(p.whatsappPhone) ?? null) : null,
    expenseCategoryId: p.accountExpenseCategoryId,
  }));
}

export type ThirdPartyLedgerRow = {
  id: string;
  // "debt" suma al saldo (le debemos más); los otros tres lo saldan.
  // "offset" = pago por compensación: se saldó con una deuda contraída con
  // otra cuenta corriente, sin movimiento de caja (ver `offset`).
  kind: "debt" | "client_payment" | "company_payment" | "offset";
  description: string;
  amount: number;
  currency: Currency;
  // Nombre de la cuenta real usada (puede ser una subcuenta) — se muestra
  // solo cuando difiere de la principal.
  accountName: string;
  // Id de esa cuenta real (principal o subcuenta) — valor inicial del
  // selector "Cuenta" al editar un Pago/Deuda (ver `updateAccountMovement`).
  accountId: string | null;
  // Aclaración "¿a dónde fue?" de esa cuenta (si la cuenta la exige).
  accountNote: string | null;
  createdByName: string;
  createdAt: Date;
  rentalId: string | null;
  rentalClientName: string | null;
  // Origen del "company_payment" (de qué cuenta propia/ajena salió la
  // plata) — null en "debt" (no tiene) y en "client_payment" (el medio ES
  // la cuenta ajena, no un origen distinto). Solo se usa al editar un "Pago"
  // o al convertirlo desde/hacia "Deuda" (ver `updateAccountMovement`).
  originId: string | null;
  originName: string | null;
  originNote: string | null;
  // Última edición real (no borrado) de este movimiento, si tiene — se
  // muestra en el lugar mismo del movimiento (ver `AccountMovementRow`).
  lastEditedByName: string | null;
  lastEditedAt: Date | null;
  // Compensación entre cuentas corrientes: en la fila "offset" es la cuenta a
  // la que se le cargó la deuda; en la "debt" que la originó, la cuenta a la
  // que se le pagó. `accountId` es la principal (para linkear su página).
  offset: { accountId: string; accountName: string; ownership: PaymentMethodOwnership } | null;
};

/**
 * Historial completo de una cuenta ajena — principal + todas sus subcuentas
 * (deudas + los dos tipos de pago que las saldan), más reciente primero. Trae
 * TODO el histórico sin acotar por mes — la UI decide cuánto mostrar de
 * entrada (ver `filterThisMonth`/`groupProviderLedgerByMonth`).
 */
export async function getThirdPartyLedger(accountId: string): Promise<ThirdPartyLedgerRow[]> {
  const members = await prisma.paymentMethod.findMany({
    where: { OR: [{ id: accountId }, { parentId: accountId }] },
    select: { id: true },
  });
  const memberIds = members.map((m) => m.id);

  const rows = await prisma.cashMovement.findMany({
    where: {
      deletedAt: null,
      OR: [
        { type: "debt", recipientPaymentMethodId: { in: memberIds } },
        { type: "income", paymentMethodId: { in: memberIds } },
        { type: "expense", recipientPaymentMethodId: { in: memberIds } },
        { type: "offset", recipientPaymentMethodId: { in: memberIds } },
      ],
    },
    include: {
      rental: { select: { clientName: true } },
      offsetDebt: { select: { recipientPaymentMethod: { select: OFFSET_ACCOUNT_SELECT } } },
      offsetPayment: { select: { recipientPaymentMethod: { select: OFFSET_ACCOUNT_SELECT } } },
      edits: {
        where: { action: "updated" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    kind:
      r.type === "debt"
        ? "debt"
        : r.type === "income"
          ? "client_payment"
          : r.type === "offset"
            ? "offset"
            : "company_payment",
    description: r.description,
    amount: Number(r.amount),
    currency: r.currency,
    accountName: (r.type === "income" ? r.paymentMethodName : r.recipientPaymentMethodName) ?? "",
    accountId: r.type === "income" ? r.paymentMethodId : r.recipientPaymentMethodId,
    accountNote: r.type === "income" ? r.paymentMethodNote : r.recipientPaymentMethodNote,
    createdByName: r.createdByName ?? AUTO_IMPORT_CREATOR_LABEL,
    createdAt: r.createdAt,
    rentalId: r.rentalId,
    rentalClientName: r.rental?.clientName ?? null,
    originId: r.type === "expense" ? r.paymentMethodId : null,
    originName: r.type === "expense" ? r.paymentMethodName : null,
    originNote: r.type === "expense" ? r.paymentMethodNote : null,
    lastEditedByName: r.edits[0]?.editedByName ?? null,
    lastEditedAt: r.edits[0]?.createdAt ?? null,
    offset: offsetCounterpart(
      r.type === "offset" ? r.offsetDebt?.recipientPaymentMethod : r.offsetPayment?.recipientPaymentMethod,
    ),
  }));
}

const OFFSET_ACCOUNT_SELECT = {
  id: true,
  name: true,
  ownership: true,
  parent: { select: { id: true, name: true } },
} as const;

function offsetCounterpart(
  account:
    | { id: string; name: string; ownership: PaymentMethodOwnership; parent: { id: string; name: string } | null }
    | null
    | undefined,
): ThirdPartyLedgerRow["offset"] {
  if (!account) return null;
  return {
    accountId: account.parent?.id ?? account.id,
    accountName: account.parent?.name ?? account.name,
    ownership: account.ownership,
  };
}
