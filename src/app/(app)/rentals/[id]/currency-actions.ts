"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { formatArs, formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { currencyChangeBlock, pricingCurrency, toArs, toUsd } from "@/lib/rental-currency";
import { planRentalCurrencyChange } from "@/lib/rental-currency-server";

/**
 * «Pasar a dólares» / «Volver a pesos» (v277, pestaña «Moneda» del ícono $):
 * el contrato entero cambia de moneda al dólar de precios de hoy (ver
 * `src/lib/rental-currency.ts`). `totalRaw` = el total a mano en la moneda
 * nueva (vacío = el convertido). Queda en «Cambios de precio» y desverifica.
 */
export async function changeRentalCurrency(
  rentalId: string,
  to: Currency,
  totalRaw: string,
): Promise<{ error?: string }> {
  const user = await requireUser();
  if (to !== "usd" && to !== "ars") return { error: "Moneda inválida." };
  const rental = await prisma.rental.findUnique({
    where: { id: rentalId },
    select: { id: true, status: true, pricing: true, bookingTotal: true, startAt: true, endAt: true },
  });
  if (!rental) return { error: "La reserva no existe." };
  const blocked = currencyChangeBlock(rental.status);
  if (blocked) return { error: blocked };
  const from = pricingCurrency(rental.pricing);
  if (from === to) return { error: to === "usd" ? "La reserva ya está en dólares." : "La reserva ya está en pesos." };

  let total: number | null = null;
  if (totalRaw.trim()) {
    total = parseAmount(totalRaw);
    if (total == null || total <= 0) return { error: "Revisá el total." };
    total = Math.round(total * 100) / 100;
  }

  const plan = await planRentalCurrencyChange(rental, to, total);
  if ("error" in plan) return { error: plan.error };

  const name = displayName(user);
  const summary = `${to === "usd" ? "Pasó a dólares" : "Volvió a pesos"} con el dólar de precios a ${formatArs(plan.rate)}${
    total != null ? ` · total a mano ${formatMoney(total, to)}` : ""
  }`;
  await prisma.$transaction(async (tx) => {
    await tx.rental.update({
      where: { id: rental.id },
      // `priceEditedAt`: de vuelta en pesos, la orden de la web toma el total de Andes (v216).
      data: { pricing: plan.pricing as Prisma.InputJsonValue, priceEditedAt: new Date() },
    });
    await tx.rentalPriceEdit.create({
      data: {
        rentalId: rental.id,
        previousTotal: plan.previousTotal,
        previousCurrency: from,
        newTotal: plan.newTotal,
        currency: to,
        summary,
        createdById: user.id,
        createdByName: name,
      },
    });
    // El cargo de cada extensión es parte del contrato (v279): pasa de moneda
    // al mismo dólar, para que el acta y el historial no muestren pesos como US$.
    const extensions = await tx.rentalExtension.findMany({
      where: { rentalId: rental.id, amount: { not: null } },
      select: { id: true, amount: true },
    });
    for (const e of extensions) {
      const amount = Number(e.amount);
      const next = to === "usd" ? toUsd(amount, plan.rate!) : toArs(amount, plan.rate!);
      await tx.rentalExtension.update({ where: { id: e.id }, data: { amount: next } });
    }
    await autoUnverifyRental(tx, rental.id, to === "usd" ? "Se pasó la reserva a dólares." : "Se volvió la reserva a pesos.");
  });
  scheduleRentalWebHold(rental.id, name);

  revalidateTag("reports", "max");
  revalidatePath(`/rentals/${rental.id}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  revalidatePath("/");
  return {};
}
