/**
 * Descuentos por forma de pago, explícitos, para que el bot y las plantillas
 * rápidas den el mismo número (v156). No hay un valor propio: cada uno sale de
 * donde ya se configura (decisión del dueño):
 * - Transferencia / cripto: el descuento de esos medios en VikRentCar (lo que
 *   muestra la web), traído por el sync (`getPaymentPriceAdjustments`). Aplica
 *   al total de la reserva.
 * - Efectivo: `PaymentMethod.optionalDiscountPercent` (Configuración → Medios
 *   de pago, v145). Aplica solo al saldo pagado en efectivo, no a la seña.
 *
 * Pura y sin `server-only`.
 */
import { joinMethods, type PaymentPriceAdjustment } from "@/lib/quote-price-options";

export type WebPaymentDiscount = { methods: string[]; percent: number };

/** Descuentos porcentuales de la web, agrupados por %, del mayor al menor. */
export function webPaymentDiscounts(adjustments: PaymentPriceAdjustment[]): WebPaymentDiscount[] {
  const byPercent = new Map<number, string[]>();
  for (const a of adjustments) {
    if (a.unit !== "percent" || !Number.isFinite(a.value) || a.value >= 0) continue;
    const pctValue = -a.value;
    const methods = byPercent.get(pctValue) ?? [];
    if (!methods.includes(a.name)) methods.push(a.name);
    byPercent.set(pctValue, methods);
  }
  return [...byPercent.entries()].map(([percent, methods]) => ({ methods, percent })).sort((a, b) => b.percent - a.percent);
}

const TRANSFER = /transfer/i;

/** El descuento por transferencia (el grupo que incluye un medio "Transferencia…"; si ninguno, el mayor). */
export function transferDiscount(discounts: WebPaymentDiscount[]): WebPaymentDiscount | null {
  return discounts.find((d) => d.methods.some((m) => TRANSFER.test(m))) ?? discounts[0] ?? null;
}

/**
 * La cuenta del descuento por pagar en efectivo, entre las que tienen un % de
 * descuento opcional. Es la marcada como billetera (`isCash`) o, si ninguna lo
 * está, la que se llama "Efectivo". Nunca otra: desde v296 las cuentas de
 * banco también pueden tener descuento opcional (5% por transferencia) y no
 * son efectivo.
 */
export function pickCashDiscountAccount<T extends { name: string; isCash: boolean }>(accounts: T[]): T | null {
  const byName = (list: T[]) => list.find((a) => /efectivo/i.test(a.name));
  const cash = accounts.filter((a) => a.isCash);
  return byName(cash) ?? cash[0] ?? byName(accounts) ?? null;
}

export type BotPaymentDiscount = { paymentMethods: string; percent: number; appliesTo: string };

/** Lo que devuelve la herramienta de precios del bot, en el orden en que conviene ofrecerlo. */
export function botPaymentDiscounts(
  web: WebPaymentDiscount[],
  cash: { name: string; percent: number } | null,
): BotPaymentDiscount[] {
  const list: BotPaymentDiscount[] = web.map((d) => ({
    paymentMethods: joinMethods(d.methods),
    percent: d.percent,
    appliesTo: "al total de la reserva (ya calculado en los precios de cada auto)",
  }));
  if (cash) {
    list.push({
      paymentMethods: cash.name,
      percent: cash.percent,
      appliesTo:
        "solo al saldo que se paga en efectivo al retirar el auto, no a la seña ni al total: no está incluido en los precios de cada auto",
    });
  }
  return list;
}
