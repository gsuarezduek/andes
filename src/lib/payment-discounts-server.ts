import "server-only";
import { prisma } from "@/lib/prisma";
import type { CashDiscountAccount } from "@/lib/cash-discount-fix";
import { pickCashDiscountAccount } from "@/lib/payment-discounts";

/**
 * Descuento opcional por pagar el saldo en efectivo (v145): la cuenta propia y
 * activa con `optionalDiscountPercent` que es efectivo (ver
 * `pickCashDiscountAccount`; el 5% de un banco no cuenta). Fuera las "Solo Finanzas" y Bitcoin (no se ofrecen a clientes).
 */
export async function getCashDiscount(): Promise<{ name: string; percent: number } | null> {
  const account = await getCashDiscountAccount();
  return account ? { name: account.name, percent: account.percent } : null;
}

/** Igual que `getCashDiscount`, con el id de la cuenta (para reconocer sus líneas de pago). */
export async function getCashDiscountAccount(): Promise<CashDiscountAccount | null> {
  const rows = await prisma.paymentMethod.findMany({
    where: { active: true, ownership: "own", financeOnly: false, isBitcoin: false, optionalDiscountPercent: { gt: 0 } },
    select: { id: true, name: true, isCash: true, optionalDiscountPercent: true },
    orderBy: { name: "asc" },
  });
  const pick = pickCashDiscountAccount(rows);
  return pick ? { id: pick.id, name: pick.name, percent: Number(pick.optionalDiscountPercent) } : null;
}
