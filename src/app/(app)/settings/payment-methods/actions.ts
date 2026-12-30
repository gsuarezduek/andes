"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { PaymentMethodOwnership, CommissionMode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { linkAccountContacts } from "@/lib/whatsapp/account-contacts";
import { parseDecimal } from "@/lib/number-input";
import { splitAccountPercent } from "@/lib/account-percent";

/** Modo de comisión por egreso: `none` por default si llega algo raro. */
function expenseCommissionModeOrDefault(v: string): CommissionMode {
  return v === "same" || v === "custom" ? v : "none";
}

/** Texto recortado, o null si viene vacío. */
function strOrNull(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
}

/** % con signo (recargo/descuento), o null si viene vacío. */
function percentOrNull(v: FormDataEntryValue | null): number | null {
  const n = parseDecimal(String(v ?? ""));
  return n !== undefined ? n : null;
}

/** Los dos % de una cuenta: en una propia o de un asociado, un descuento siempre es opcional (v304, v306). */
function accountPercents(
  u: Pick<PaymentMethodUpdateInput, "ownership" | "isBitcoin" | "adjustmentPercent" | "optionalDiscountPercent">,
) {
  return splitAccountPercent({
    ownership: u.ownership,
    isBitcoin: u.isBitcoin,
    adjustmentPercent: percentOrNull(u.adjustmentPercent),
    optionalDiscountPercent: percentOrNull(u.optionalDiscountPercent),
  });
}

/** Monto con signo (ajuste de saldo), o 0 si viene vacío/inválido. */
function amountOrZero(v: FormDataEntryValue | null): number {
  return parseDecimal(String(v ?? "")) ?? 0;
}

/** Cantidad de BTC (hasta 8 decimales); vacío o inválido = 0. */
function btcOrZero(v: FormDataEntryValue | null): number {
  const n = parseDecimal(String(v ?? "")) ?? 0;
  return Math.round(n * 1e8) / 1e8;
}

/** Tipo de cuenta: obligatorio, sin estado "indiferente" — el select del
 *  form siempre manda uno de los cuatro; si algo raro llega, cae en "own". */
function ownershipOrDefault(v: FormDataEntryValue | null): PaymentMethodOwnership {
  return v === "associate" || v === "provider" || v === "misc" ? v : "own";
}

export async function createPaymentMethod(formData: FormData) {
  await requireAdmin();
  const name = strOrNull(formData.get("name"));
  if (!name) return;
  const max = await prisma.paymentMethod.aggregate({ _max: { ordering: true } });
  const ownership = ownershipOrDefault(formData.get("ownership"));
  // Solo cuentas propias; una cuenta Bitcoin no es efectivo (ver schema).
  const isBitcoin = ownership === "own" && formData.get("isBitcoin") === "on";
  await prisma.paymentMethod.create({
    data: {
      name,
      // Un descuento en una cuenta propia o de un asociado queda como opcional (v304, v306).
      ...splitAccountPercent({
        ownership,
        isBitcoin,
        adjustmentPercent: percentOrNull(formData.get("adjustmentPercent")),
        optionalDiscountPercent: null,
      }),
      reference: strOrNull(formData.get("reference")),
      requiresNote: formData.get("requiresNote") === "on",
      isCash: !isBitcoin && formData.get("isCash") === "on",
      isBitcoin,
      ownership,
      ordering: (max._max.ordering ?? 0) + 1,
    },
  });
  revalidatePath("/settings/payment-methods");
}

export type PaymentMethodUpdateInput = {
  id: string;
  name: string;
  adjustmentPercent: string;
  // Ver `PaymentMethod.optionalDiscountPercent` en el schema. Solo cuentas propias y de asociados.
  optionalDiscountPercent: string;
  reference: string;
  requiresNote: boolean;
  isCash: boolean;
  // Solo cuentas propias — ver `PaymentMethod.isBitcoin` en el schema. Si
  // está activo, se apagan efectivo, fondos, facturación y comisiones.
  isBitcoin: boolean;
  // Solo cuentas propias — ver `PaymentMethod.hasInvestmentFunds` en el
  // schema. Habilita el bloque "Fondos de inversión" en su página de Saldos.
  hasInvestmentFunds: boolean;
  // Solo cuentas propias, no Bitcoin — ver `PaymentMethod.yieldsOnBalance`
  // en el schema. Habilita «Cargar rendimiento» en su página de Saldos.
  yieldsOnBalance: boolean;
  // Solo cuentas propias — ver `PaymentMethod.autoInvoice` en el schema.
  autoInvoice: boolean;
  // Solo cuentas propias, y solo el propietario puede cambiarlo — ver
  // `PaymentMethod.financeOnly` en el schema. Un no-propietario que mande un
  // valor distinto es ignorado (se conserva el que ya estaba en la base).
  financeOnly: boolean;
  // Solo cuentas propias — ver `PaymentMethod.noBankReference` en el schema (v239).
  noBankReference: boolean;
  ownership: PaymentMethodOwnership;
  // Cuenta principal (misma entidad, otra cuenta real) — ver comentario en el
  // schema. `null` = cuenta principal (no es subcuenta de nadie).
  parentId: string | null;
  // Teléfono de WhatsApp de este proveedor/asociado — link directo a su
  // conversación desde la tarjeta en Caja (ver third-party-accounts.ts).
  whatsappPhone: string;
  // Comisión que cobra esta cuenta por cada ingreso (solo cuentas propias) —
  // ver `PaymentMethod.commissionPercent` en el schema. Vacío = sin comisión.
  commissionPercent: string;
  commissionFixed: string;
  commissionCategoryId: string | null;
  // Comisión que esta cuenta genera por cada egreso (solo cuentas propias) —
  // ver `PaymentMethod.expenseCommissionMode` en el schema. "same" espeja en
  // vivo la comisión por ingreso de arriba (no la copia); "custom" usa los
  // campos propios de acá abajo.
  expenseCommissionMode: string;
  expenseCommissionPercent: string;
  expenseCommissionFixed: string;
  expenseCommissionCategoryId: string | null;
  // Categoría del gasto en Reportes (solo proveedores/asociados, solo la
  // cuenta principal) — ver `PaymentMethod.accountExpenseCategoryId`.
  accountExpenseCategoryId: string | null;
  // Corrección manual del saldo calculado (no tiene sentido en `misc`, que no
  // lleva cuenta corriente) — ver `PaymentMethod.balanceAdjustmentArs/Usd` en
  // el schema. Vacío = sin ajuste.
  balanceAdjustmentArs: string;
  balanceAdjustmentUsd: string;
  // Solo cuentas Bitcoin: BTC iniciales (ver `balanceAdjustmentBtc` en el schema).
  balanceAdjustmentBtc: string;
};

/**
 * Guarda de una sola vez los cambios pendientes de varios medios de pago (un
 * solo botón "Guardar cambios" en vez de uno por fila). Ignora las entradas
 * con nombre vacío (no debería pasar: el botón se deshabilita antes).
 *
 * Valida `parentId` contra el estado real en la base (no contra lo que manda
 * el batch, para no depender del orden): solo `associate`/`provider` admiten
 * subcuentas (`own`/`misc` no tienen cuenta corriente que agrupar), no puede
 * apuntar a sí misma, la cuenta principal elegida no puede ser a su vez
 * subcuenta de otra (jerarquía de un solo nivel), tiene que ser del mismo
 * tipo de cuenta, y esta fila no puede tener ya sus propias subcuentas (si
 * las tiene, hay que desvincularlas primero — evita que una cadena de 3
 * niveles quede "escondida").
 */
export async function updatePaymentMethods(updates: PaymentMethodUpdateInput[]) {
  const actor = await requireAdmin();
  const valid = updates.filter((u) => u.name.trim() !== "");
  if (valid.length === 0) return;

  const all = await prisma.paymentMethod.findMany({
    select: { id: true, parentId: true, ownership: true, financeOnly: true, isBitcoin: true },
  });
  const byId = new Map(all.map((a) => [a.id, a]));
  const parentIds = new Set(all.filter((a) => a.parentId).map((a) => a.parentId!));

  // Una cuenta con traspasos en BTC no puede dejar de ser Bitcoin: esos BTC
  // quedarían en una cuenta que no los muestra.
  for (const u of valid) {
    const isBitcoin = u.ownership === "own" && u.isBitcoin;
    if (isBitcoin || !byId.get(u.id)?.isBitcoin) continue;
    const btcTransfers = await prisma.accountTransfer.count({
      where: {
        deletedAt: null,
        OR: [
          { fromAccountId: u.id, fromCurrency: "btc" },
          { toAccountId: u.id, toCurrency: "btc" },
        ],
      },
    });
    if (btcTransfers > 0) {
      throw new Error(
        `"${u.name.trim()}" tiene compras o ventas de BTC cargadas: no puede dejar de ser una cuenta Bitcoin.`,
      );
    }
  }

  for (const u of valid) {
    if (!u.parentId) continue;
    if (u.ownership !== "associate" && u.ownership !== "provider") {
      throw new Error("Las subcuentas son solo para cuentas de asociados o proveedores.");
    }
    if (u.parentId === u.id) throw new Error("Una cuenta no puede ser su propia principal.");
    if (parentIds.has(u.id)) {
      throw new Error("Esta cuenta ya tiene subcuentas propias — desvinculalas antes de convertirla en subcuenta de otra.");
    }
    const parent = byId.get(u.parentId);
    if (!parent) throw new Error("La cuenta principal elegida no existe.");
    if (parent.parentId) throw new Error("La cuenta principal elegida ya es una subcuenta de otra — no se pueden anidar.");
    if (parent.ownership !== u.ownership) {
      throw new Error("La cuenta principal tiene que ser del mismo tipo de cuenta.");
    }
  }

  // Comisión: números positivos y categoría existente. Solo tiene sentido en
  // cuentas propias — en las demás se guarda vacía. La comisión por egreso
  // sigue el mismo criterio; en modo "custom" valida sus propios campos, en
  // "same"/"none" se guardan nulos (en "same" se resuelve en vivo contra la
  // comisión por ingreso — ver `resolveExpenseCommissionConfig` — no se
  // copia nada acá).
  const categoryIds = new Set((await prisma.cashMovementCategory.findMany({ select: { id: true } })).map((c) => c.id));
  const commissions = new Map<string, { percent: number | null; fixed: number | null; categoryId: string | null }>();
  const expenseCommissions = new Map<
    string,
    { mode: CommissionMode; percent: number | null; fixed: number | null; categoryId: string | null }
  >();
  for (const u of valid) {
    const discount = accountPercents(u).optionalDiscountPercent;
    if (discount != null && (discount < 0 || discount >= 100)) {
      throw new Error(`Descuento opcional inválido en "${u.name.trim()}": va de 0 a menos de 100.`);
    }
    const percent = percentOrNull(u.commissionPercent);
    const fixed = percentOrNull(u.commissionFixed);
    if ((percent != null && (percent < 0 || percent > 100)) || (fixed != null && fixed < 0)) {
      throw new Error(
        `Comisión por ingreso inválida en "${u.name.trim()}": el porcentaje va de 0 a 100 y el monto fijo no puede ser negativo.`,
      );
    }
    if (u.commissionCategoryId && !categoryIds.has(u.commissionCategoryId)) {
      throw new Error(`La categoría de la comisión por ingreso de "${u.name.trim()}" ya no existe.`);
    }
    const own = u.ownership === "own";
    commissions.set(u.id, {
      percent: own && percent ? percent : null,
      fixed: own && fixed ? fixed : null,
      categoryId: own ? (u.commissionCategoryId ?? null) : null,
    });

    const expenseMode = expenseCommissionModeOrDefault(u.expenseCommissionMode);
    const expensePercent = percentOrNull(u.expenseCommissionPercent);
    const expenseFixed = percentOrNull(u.expenseCommissionFixed);
    if (
      expenseMode === "custom" &&
      ((expensePercent != null && (expensePercent < 0 || expensePercent > 100)) ||
        (expenseFixed != null && expenseFixed < 0))
    ) {
      throw new Error(
        `Comisión por egreso inválida en "${u.name.trim()}": el porcentaje va de 0 a 100 y el monto fijo no puede ser negativo.`,
      );
    }
    if (expenseMode === "custom" && u.expenseCommissionCategoryId && !categoryIds.has(u.expenseCommissionCategoryId)) {
      throw new Error(`La categoría de la comisión por egreso de "${u.name.trim()}" ya no existe.`);
    }
    if (u.accountExpenseCategoryId && !categoryIds.has(u.accountExpenseCategoryId)) {
      throw new Error(`La categoría del gasto de "${u.name.trim()}" ya no existe.`);
    }
    expenseCommissions.set(u.id, {
      mode: own ? expenseMode : "none",
      percent: own && expenseMode === "custom" && expensePercent ? expensePercent : null,
      fixed: own && expenseMode === "custom" && expenseFixed ? expenseFixed : null,
      categoryId: own && expenseMode === "custom" ? (u.expenseCommissionCategoryId ?? null) : null,
    });
  }

  await prisma.$transaction(
    valid.map((u) => {
      // Una cuenta Bitcoin solo se mueve con traspasos en BTC: no es efectivo,
      // no tiene fondos, no factura ni cobra comisión.
      const isBitcoin = u.ownership === "own" && u.isBitcoin;
      return prisma.paymentMethod.update({
        where: { id: u.id },
        data: {
          name: u.name.trim(),
          ...accountPercents(u),
          reference: strOrNull(u.reference),
          requiresNote: u.requiresNote,
          isCash: isBitcoin ? false : u.isCash,
          isBitcoin,
          // Solo tiene sentido en cuentas propias — en las demás se guarda en false.
          hasInvestmentFunds: u.ownership === "own" && !isBitcoin ? u.hasInvestmentFunds : false,
          yieldsOnBalance: u.ownership === "own" && !isBitcoin ? u.yieldsOnBalance : false,
          autoInvoice: u.ownership === "own" && !isBitcoin ? u.autoInvoice : false,
          // Solo cuentas propias y solo el propietario puede cambiarlo — un
          // no-propietario que mande otro valor es ignorado (se conserva el
          // que ya estaba en la base).
          financeOnly:
            u.ownership === "own" ? (actor.owner ? u.financeOnly : byId.get(u.id)!.financeOnly) : false,
          noBankReference: u.ownership === "own" && !isBitcoin && !u.isCash ? u.noBankReference : false,
          ownership: u.ownership,
          parentId: u.parentId,
          whatsappPhone: strOrNull(u.whatsappPhone),
          commissionPercent: isBitcoin ? null : commissions.get(u.id)!.percent,
          commissionFixed: isBitcoin ? null : commissions.get(u.id)!.fixed,
          commissionCategoryId: isBitcoin ? null : commissions.get(u.id)!.categoryId,
          expenseCommissionMode: isBitcoin ? "none" : expenseCommissions.get(u.id)!.mode,
          expenseCommissionPercent: isBitcoin ? null : expenseCommissions.get(u.id)!.percent,
          expenseCommissionFixed: isBitcoin ? null : expenseCommissions.get(u.id)!.fixed,
          expenseCommissionCategoryId: isBitcoin ? null : expenseCommissions.get(u.id)!.categoryId,
          // Solo cuentas corrientes y solo la principal (las subcuentas heredan).
          accountExpenseCategoryId:
            (u.ownership === "associate" || u.ownership === "provider") && !u.parentId
              ? (u.accountExpenseCategoryId ?? null)
              : null,
          // No tiene sentido en `misc` (sin cuenta corriente) — ahí se guarda en 0.
          balanceAdjustmentArs: u.ownership === "misc" ? 0 : amountOrZero(u.balanceAdjustmentArs),
          balanceAdjustmentUsd: u.ownership === "misc" ? 0 : amountOrZero(u.balanceAdjustmentUsd),
          balanceAdjustmentBtc: isBitcoin ? btcOrZero(u.balanceAdjustmentBtc) : 0,
        },
      });
    }),
  );
  revalidatePath("/settings/payment-methods");
  revalidatePath("/caja");
  // La categoría del gasto de una cuenta corriente cambia la torta de Reportes (cacheado).
  revalidateTag("reports", "max");
  // Un teléfono de WhatsApp nuevo en un proveedor o asociado vuelve internos sus chats (v241).
  after(() => linkAccountContacts().catch((err) => console.error("whatsapp account contacts failed", err)));
}

export async function togglePaymentMethod(id: string) {
  await requireAdmin();
  const item = await prisma.paymentMethod.findUnique({ where: { id } });
  if (item) {
    await prisma.paymentMethod.update({ where: { id }, data: { active: !item.active } });
  }
  revalidatePath("/settings/payment-methods");
}

/**
 * Borrar es un delete real, a diferencia de Caja/Caja Fuerte (soft-delete).
 * No rompe nada aunque ya se haya usado: `CashMovement.paymentMethodId` es una
 * FK opcional sin `onDelete: Restrict`, así que Postgres la deja en null y
 * `paymentMethodName` (el snapshot ya guardado) sigue mostrando el nombre —
 * mismo criterio documentado del proyecto ("el movimiento ya cargado no se ve
 * afectado"). El único costo es que ese movimiento deja de aparecer en el
 * filtro "por cuenta" de Caja (que sí filtra por el id vivo).
 */
export async function deletePaymentMethod(id: string): Promise<void> {
  await requireAdmin();
  await prisma.paymentMethod.delete({ where: { id } });
  revalidatePath("/settings/payment-methods");
  revalidatePath("/caja");
}

/** Reordena solo entre "hermanas": mismo grupo (propia/asociado/proveedor) y
 *  mismo nivel — cuentas de primer nivel entre sí, o las subcuentas de una
 *  misma principal entre sí. La lista se muestra así (cada subcuenta debajo de
 *  su principal), así que "subir"/"bajar" no debe saltar de grupo ni sacar una
 *  subcuenta de debajo de su principal. Las desactivadas se listan aparte: se
 *  saltean, si no "subir" movería contra una fila que no está a la vista. */
export async function movePaymentMethod(id: string, dir: "up" | "down") {
  await requireAdmin();
  const all = await prisma.paymentMethod.findMany({ orderBy: { ordering: "asc" } });
  const current = all.find((i) => i.id === id);
  if (!current) return;
  const group = all.filter(
    (i) => i.ownership === current.ownership && i.parentId === current.parentId && i.active === current.active,
  );
  const idx = group.findIndex((i) => i.id === id);
  const swap = dir === "up" ? idx - 1 : idx + 1;
  if (idx < 0 || swap < 0 || swap >= group.length) return;
  const a = group[idx];
  const b = group[swap];
  await prisma.$transaction([
    prisma.paymentMethod.update({ where: { id: a.id }, data: { ordering: b.ordering } }),
    prisma.paymentMethod.update({ where: { id: b.id }, data: { ordering: a.ordering } }),
  ]);
  revalidatePath("/settings/payment-methods");
}

/**
 * Asocia/desasocia un nombre de método de pago de VikRentCar (`WpPaymentMethod`,
 * completado solo por el sync a medida que ve nombres reales) a un medio de
 * pago de Andes. Cuando la asociación queda en exactamente uno, el sync puede
 * confirmar solo el ingreso importado de esa reserva (ver `booking-upsert.ts`);
 * con 0 o 2+, sigue quedando "sin confirmar" para que alguien lo elija a mano.
 */
export async function toggleWpPaymentMethodMapping(
  wpPaymentMethodId: string,
  paymentMethodId: string,
  linked: boolean,
) {
  await requireAdmin();
  await prisma.wpPaymentMethod.update({
    where: { id: wpPaymentMethodId },
    data: {
      paymentMethods: linked
        ? { connect: { id: paymentMethodId } }
        : { disconnect: { id: paymentMethodId } },
    },
  });
  revalidatePath("/settings/payment-methods");
}
