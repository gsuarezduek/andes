"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { storage } from "@/lib/storage";
import { paymentsToCashMovements } from "@/lib/cash";
import { syncCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { getUsdRateHistory } from "@/lib/usd-rate-queries";
import { roomPaidTotal } from "@/lib/rooms/payments";
import { cardLast4, keysBelongToDraft, roomCheckInInputSchema } from "@/lib/rooms/check-in";
import { generateAndSendRoomCheckIn, getCurrentRoomContract } from "@/lib/rooms/check-in-server";

/**
 * Guarda la ficha de ingreso firmada de una estadía. Una sola por estadía e
 * inmutable. Si vino una garantía, la registra en Caja → Garantías vinculada
 * a la estadía (mismo ciclo Devolver/Cobrar que la de los autos). El PDF y
 * los emails salen después de responder (`after()`): nunca demoran el ingreso.
 */
export async function saveRoomCheckIn(bookingId: string, raw: unknown): Promise<{ id?: string; error?: string }> {
  const user = await requireUser();
  const parsed = roomCheckInInputSchema.safeParse(raw);
  if (!parsed.success) return { error: "Faltan datos o hay un dato inválido. Revisá los pasos." };
  const input = parsed.data;

  const booking = await prisma.roomBooking.findUnique({
    where: { id: bookingId },
    include: {
      room: true,
      checkIn: { select: { id: true, draftId: true } },
      cashMovements: { where: { deletedAt: null, type: "income", isGuarantee: false } },
    },
  });
  if (!booking) return { error: "La estadía no existe." };
  // Doble toque en "Confirmar" (o reintento tras un corte): devuelve la misma ficha.
  if (booking.checkIn) {
    return booking.checkIn.draftId === input.draftId
      ? { id: booking.checkIn.id }
      : { error: "Esta estadía ya tiene una ficha de ingreso firmada." };
  }
  if (booking.isBlock || booking.status === "cancelled") {
    return { error: "No se puede hacer el ingreso de un bloqueo o de una estadía cancelada." };
  }

  const expectedSignature = `uploads/${input.draftId}/signature.png`;
  if (input.signatureKey !== expectedSignature || !keysBelongToDraft(input.draftId, input.documentKeys)) {
    return { error: "Los archivos subidos no corresponden a este ingreso. Volvé a cargarlos." };
  }
  try {
    await storage().get(input.signatureKey);
  } catch {
    return { error: "La firma todavía no terminó de subir. Esperá unos segundos y volvé a confirmar." };
  }

  // Garantía: medio de pago válido y que el usuario pueda usar.
  const guarantee = input.guarantee ? { ...input.guarantee, isGuarantee: true } : null;
  if (guarantee) {
    if (!guarantee.methodId) return { error: "Elegí el medio de pago de la garantía." };
    const method = await prisma.paymentMethod.findUnique({ where: { id: guarantee.methodId } });
    if (!method || !method.active || method.isBitcoin) return { error: "Medio de pago de la garantía inválido." };
    if (method.financeOnly && !hasFinanceAccess(user.role, user.owner)) return { error: "Medio de pago de la garantía inválido." };
    if (method.requiresNote && !guarantee.note) return { error: "Indicá a dónde fue la garantía." };
  }

  const currency = booking.currency;
  const { paid } = roomPaidTotal(
    booking.cashMovements.map((m) => ({
      amount: Number(m.amount),
      currency: m.currency,
      exchangeRate: m.exchangeRate == null ? null : Number(m.exchangeRate),
      createdAt: m.createdAt,
    })),
    currency,
    await getUsdRateHistory(),
  );

  // La versión que se le mostró al huésped, si existe; si no, la vigente.
  let contractVersionId = input.contractVersionId;
  if (contractVersionId) {
    const exists = await prisma.roomContractVersion.findUnique({ where: { id: contractVersionId }, select: { id: true } });
    if (!exists) contractVersionId = (await getCurrentRoomContract()).versionId;
  }

  const byName = displayName(user);
  const roomLabel = /^habitaci[oó]n/i.test(booking.room.name) ? booking.room.name : `Habitación ${booking.room.name}`;

  let checkInId: string;
  try {
    checkInId = await prisma.$transaction(async (tx) => {
      const created = await tx.roomCheckIn.create({
        data: {
          bookingId: booking.id,
          draftId: input.draftId,
          language: input.language,
          guestName: input.guestName,
          guestDocNumber: input.guestDocNumber,
          guestNationality: input.guestNationality,
          guestAddress: input.guestAddress,
          guestCountry: input.guestCountry,
          guestPhone: input.guestPhone,
          guestEmail: input.guestEmail,
          emergencyContact: input.emergencyContact,
          cardBrand: input.cardBrand,
          cardLast4: input.cardLast4 ? cardLast4(input.cardLast4) : null,
          documentKeys: input.documentKeys,
          inventory: input.inventory,
          inventoryNotes: input.inventoryNotes,
          roomName: booking.room.name,
          roomAddress: booking.room.address,
          startDate: booking.startDate,
          endDate: booking.endDate,
          checkInTime: booking.room.checkInTime,
          checkOutTime: booking.room.checkOutTime,
          currency,
          totalAmount: booking.totalAmount,
          paidAmount: Math.round(paid * 100) / 100,
          guaranteeAmount: guarantee ? (guarantee.usdAmount ?? guarantee.adjustedAmount) : null,
          guaranteeCurrency: guarantee ? (guarantee.usdAmount != null ? "usd" : "ars") : null,
          guaranteeMethodName: guarantee?.methodName ?? null,
          contractVersionId,
          signatureKey: input.signatureKey,
          signerName: input.signerName,
          userId: user.id,
          userName: byName,
        },
      });

      if (guarantee) {
        const movement = await tx.cashMovement.create({
          data: paymentsToCashMovements([guarantee], {
            roomBookingId: booking.id,
            createdById: user.id,
            createdByName: byName,
            description: `Garantía — ${roomLabel} — ${input.guestName}`,
          })[0],
        });
        await syncCommission(tx, movement.id, { id: user.id, name: byName });
        await syncAutoInvoice(tx, movement.id);
      }

      // El iCal casi nunca trae el nombre: si la estadía no lo tenía, queda el de la ficha.
      if (!booking.guestName?.trim()) {
        await tx.roomBooking.update({ where: { id: booking.id }, data: { guestName: input.guestName } });
      }
      return created.id;
    });
  } catch (e) {
    // Carrera entre dos confirmaciones simultáneas: la otra ya la creó.
    const existing = await prisma.roomCheckIn.findUnique({ where: { bookingId: booking.id }, select: { id: true, draftId: true } });
    if (existing?.draftId === input.draftId) return { id: existing.id };
    console.error(`[room-check-in] no se pudo guardar (booking ${booking.id})`, e);
    return { error: "No se pudo guardar el ingreso. Probá de nuevo." };
  }

  after(async () => {
    try {
      await generateAndSendRoomCheckIn(checkInId);
    } catch (e) {
      console.error(`[room-check-in] no se pudo generar/enviar el PDF (${checkInId})`, e);
    }
  });

  revalidatePath(`/rooms/${booking.roomId}/bookings/${booking.id}`);
  revalidatePath(`/rooms/${booking.roomId}`);
  if (guarantee) revalidatePath("/caja");
  return { id: checkInId };
}

/** Regenera el PDF y reenvía los emails de una ficha (cualquier rol, como "Reenviar acta"). */
export async function resendRoomCheckIn(checkInId: string): Promise<{ ok?: boolean; error?: string }> {
  await requireUser();
  const c = await prisma.roomCheckIn.findUnique({ where: { id: checkInId }, include: { booking: { select: { roomId: true } } } });
  if (!c) return { error: "La ficha no existe." };
  try {
    await generateAndSendRoomCheckIn(checkInId);
  } catch (e) {
    console.error(`[room-check-in] reenvío falló (${checkInId})`, e);
    return { error: "No se pudo generar o enviar la ficha. Probá de nuevo en un momento." };
  }
  revalidatePath(`/rooms/${c.booking.roomId}/bookings/${c.bookingId}`);
  return { ok: true };
}
