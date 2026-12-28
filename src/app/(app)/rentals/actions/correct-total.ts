"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { formatMoney, type ContractPricing } from "@/lib/contract";
import { agreedDiscountLabel, readAgreedDiscount } from "@/lib/agreed-discount";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { pricingCurrency } from "@/lib/rental-currency";
import { planTotalCorrection } from "@/lib/rental-price-edit";
import { autoUnverifyRental } from "@/lib/rental-verification-server";

/**
 * Corrige el total de una reserva finalizada (v295, solo admin): para un total
 * que quedó mal cargado, no para un saldo que se decide no cobrar (eso es
 * `writeOffRentalBalance`). No toca Caja, la inspección firmada ni su acta, y
 * queda en «Cambios de precio» con autor y motivo. `expectedTotal` = el total
 * que veía el admin: si cambió mientras tanto, no se pisa.
 */
export async function correctRentalTotal(
  rentalId: string,
  input: { total: string; expectedTotal: number; reason: string },
): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const total = parseAmount(String(input.total ?? "").trim());
  if (total == null || !Number.isFinite(total) || total <= 0) return { error: "El total tiene que ser un número mayor a cero." };
  const reason = String(input.reason ?? "").trim().slice(0, 300);
  if (reason.length < 3) return { error: "Indicá el motivo." };

  const error = await prisma.$transaction(async (tx): Promise<string | null> => {
    const rental = await tx.rental.findUnique({ where: { id: rentalId }, select: { status: true, pricing: true } });
    if (!rental) return "La reserva no existe.";
    if (rental.status !== "finished") {
      return "Esta corrección es para reservas finalizadas. En las demás, usá «Precio y extras».";
    }
    const pricing = (rental.pricing ?? {}) as ContractPricing;
    if (pricing.total == null) return "Esta reserva no tiene un total de contrato para corregir.";
    if (pricing.writeOff) return "La reserva tiene un saldo condonado: deshacé la condonación antes de corregir el total.";
    if (Math.abs(pricing.total - input.expectedTotal) >= 0.01) {
      return "El total cambió mientras lo corregías. Recargá la página y volvé a intentar.";
    }
    const next = planTotalCorrection(pricing, total);
    if (Math.abs(next.total! - pricing.total) < 0.01) return "El total nuevo es igual al actual.";

    const currency = pricingCurrency(pricing);
    const discount = readAgreedDiscount(pricing);
    const summary = [
      `Corrección del total: ${reason}`,
      ...(discount ? [`Se quitó: ${agreedDiscountLabel(discount)} ${formatMoney(discount.amount, currency)}`] : []),
    ].join(" · ");
    await tx.rental.update({ where: { id: rentalId }, data: { pricing: next as Prisma.InputJsonValue } });
    await tx.rentalPriceEdit.create({
      data: {
        rentalId,
        previousTotal: pricing.total,
        newTotal: next.total!,
        previousCurrency: currency,
        currency,
        summary,
        afterReturn: true,
        createdById: admin.id,
        createdByName: displayName(admin),
      },
    });
    await autoUnverifyRental(tx, rentalId, "Se corrigió el total de la reserva finalizada.");
    return null;
  });
  if (error) return { error };

  revalidateTag("reports", "max");
  revalidatePath(`/rentals/${rentalId}`);
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  revalidatePath("/caja");
  revalidatePath("/");
  return {};
}
