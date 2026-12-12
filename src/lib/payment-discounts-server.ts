import "server-only";
import { prisma } from "@/lib/prisma";
import type { CashDiscountAccount } from "@/lib/cash-discount-fix";

/**
 * Descuento opcional por pagar el saldo en efectivo (v145): la cuenta propia y
 * activa con `optionalDiscountPercent`, preferentemente la que se llama
 * "Efectivo". Fuera las "Solo Finanzas" y Bitcoin (no se ofrecen a clientes).
 */
export async function getCashDiscount(): Promise<{ name: string; percent: number } | null> {
  const account = await getCashDiscountAccount();
  return account ? { name: account.name, percent: account.percent } : null;
}

/** Igual que `getCashDiscount`, con el id de la cuenta (para reconocer sus líneas de pago). */
export async function getCashDiscountAccount(): Promise<CashDiscountAccount | null> {
  const rows = await prisma.paymentMethod.findMany({
    where: { active: true, ownership: "own", financeOnly: false, isBitcoin: false, optionalDiscountPercent: { gt: 0 } },
    select: { id: true, name: true, optionalDiscountPercent: true },
    orderBy: { name: "asc" },
  });
  const pick = rows.find((r) => /efectivo/i.test(r.name)) ?? rows[0];
  return pick ? { id: pick.id, name: pick.name, percent: Number(pick.optionalDiscountPercent) } : null;
}
