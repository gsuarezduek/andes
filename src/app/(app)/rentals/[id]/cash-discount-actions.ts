"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { getCashDiscountAccount } from "@/lib/payment-discounts-server";
import { applyCashDiscountToRental, undoCashDiscountOnRental } from "@/lib/cash-discount-fix-server";

function revalidateLists() {
  revalidatePath("/rentals");
  revalidatePath("/calendar");
  revalidatePath("/caja", "layout");
  revalidatePath("/");
  revalidateTag("reports", "max");
}

function revalidateRental(rentalId: string) {
  revalidatePath(`/rentals/${rentalId}`);
  revalidateLists();
}

/**
 * "Aplicar descuento en efectivo" (v200): el cliente pagó el saldo en
 * efectivo con descuento pero el pago se cargó sin marcarlo. La línea pasa a
 * cancelar el saldo; lo cobrado en Caja no cambia.
 */
export async function applyCashDiscount(rentalId: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const account = await getCashDiscountAccount();
  if (!account) return { error: "Ninguna cuenta tiene cargado un % de descuento opcional (Configuración → Medios de pago)." };

  const res = await prisma.$transaction((tx) =>
    applyCashDiscountToRental(tx, rentalId, account, { id: admin.id, name: displayName(admin) }),
  );
  if ("error" in res) return { error: res.error };
  revalidateRental(rentalId);
  return {};
}

/** Deshace un descuento aplicado después (línea `index` de los pagos de la reserva). */
export async function undoCashDiscount(rentalId: string, index: number): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  if (!Number.isInteger(index) || index < 0) return { error: "Pago inválido." };
  const res = await prisma.$transaction((tx) =>
    undoCashDiscountOnRental(tx, rentalId, index, { id: admin.id, name: displayName(admin) }),
  );
  if (res.error) return res;
  revalidateRental(rentalId);
  return {};
}

/**
 * Corrección en lote desde Caja → "Descuento en efectivo sin marcar": solo
 * aplica en las reservas donde el descuento deja el saldo en $0. Cada reserva
 * en su propia transacción: si una falla, las demás quedan corregidas.
 */
export async function applyCashDiscountBulk(
  rentalIds: string[],
): Promise<{ error?: string; applied?: number; failed?: { id: string; error: string }[] }> {
  const admin = await requireAdmin();
  if (!Array.isArray(rentalIds) || rentalIds.length === 0) return { error: "Elegí al menos una reserva." };
  if (rentalIds.length > 500) return { error: "Demasiadas reservas de una vez." };
  const account = await getCashDiscountAccount();
  if (!account) return { error: "Ninguna cuenta tiene cargado un % de descuento opcional (Configuración → Medios de pago)." };

  const actor = { id: admin.id, name: displayName(admin) };
  let applied = 0;
  const failed: { id: string; error: string }[] = [];
  for (const id of new Set(rentalIds.filter((x) => typeof x === "string"))) {
    const res = await prisma.$transaction((tx) => applyCashDiscountToRental(tx, id, account, actor));
    if ("error" in res) failed.push({ id, error: res.error });
    else {
      applied++;
      revalidatePath(`/rentals/${id}`);
    }
  }
  revalidateLists();
  return { applied, failed };
}
