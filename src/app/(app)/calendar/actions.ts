"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { buildQuoteRange } from "@/lib/quote-estimate";
import { prisma } from "@/lib/prisma";
import { createRentalQuote, updateRentalQuote, deleteRentalQuote, type QuoteInput } from "@/lib/rental-quotes";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { parseExtraChoices } from "@/lib/rental-price";
import { getWebExtras } from "@/lib/rental-price-catalog";
import { quoteDayRent, quoteExtrasFromChoices } from "@/lib/quote-extras";
import { getLongRentalTiers } from "@/lib/long-rental-settings";
import { discountInputFromForm } from "@/lib/agreed-discount";
import { parseAmount as parseMoney } from "@/lib/competitor-prices/quote-input";
import { sendQuoteWhatsApp, type SendQuoteWhatsAppResult } from "./quote-whatsapp-actions";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";
import { extrasIn } from "@/lib/usd-pricing/quote";
import type { Currency } from "@/lib/currency";

function emptyToNull(v: FormDataEntryValue | null): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
}

function parseAmount(v: FormDataEntryValue | null): number | null {
  const raw = emptyToNull(v);
  const n = raw != null ? Number(raw.replace(",", ".")) : null;
  return n != null && Number.isFinite(n) ? n : null;
}

function parsePlaceId(v: FormDataEntryValue | null): number | null {
  const n = Number(emptyToNull(v));
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function parseQuoteForm(formData: FormData): Promise<QuoteInput | { error: string }> {
  // Moneda (v275): en dólares, los extras de la web (en pesos) se pasan con el
  // dólar de precios, que queda guardado en el presupuesto.
  const currency: Currency = formData.get("currency") === "usd" ? "usd" : "ars";
  const fxRate = currency === "usd" ? (await getPricingFx()).rate : null;
  if (currency === "usd" && fxRate == null) {
    return { error: "No hay dólar de precios (Vehículos → Tarifas → Precios en USD): no se puede guardar en dólares." };
  }
  const vehicleId = String(formData.get("vehicleId") ?? "").trim();
  const startDate = String(formData.get("startDate") ?? "").trim();
  const endDate = String(formData.get("endDate") ?? startDate).trim();
  const { startAt, endAt } = buildQuoteRange(
    startDate,
    endDate,
    emptyToNull(formData.get("pickupTime")),
    emptyToNull(formData.get("returnTime")),
  );
  // El nombre del lugar se congela al guardar (por si después se renombra o
  // se borra en VikRentCar); el id solo precarga el formulario al editar.
  const pickupPlaceId = parsePlaceId(formData.get("pickupPlaceId"));
  const returnPlaceId = parsePlaceId(formData.get("returnPlaceId"));
  const placeIds = [pickupPlaceId, returnPlaceId].filter((id): id is number => id != null);
  const places = placeIds.length
    ? await prisma.wpPlace.findMany({ where: { id: { in: placeIds } }, select: { id: true, name: true } })
    : [];
  const placeName = (id: number | null) => places.find((p) => p.id === id)?.name ?? null;
  const fee = parseAmount(formData.get("deliveryFee"));
  // Extras (v230): importe con los días del presupuesto, nombre congelado.
  const choices = parseExtraChoices(formData.get("extras"));
  // El permiso de cruce a Chile vale un día del alquiler del presupuesto, con el descuento por alquiler largo.
  const estimatedTotal = parseAmount(formData.get("estimatedTotal"));
  const days = quoteBillableDays(startAt, endAt);
  const extras =
    choices.length > 0 ? quoteExtrasFromChoices(
          choices,
          extrasIn(await getWebExtras(), currency, fxRate),
          days,
          quoteDayRent(estimatedTotal, days, await getLongRentalTiers()),
        ) : [];
  // Descuento acordado (v249): un valor inválido no llega acá (el formulario
  // no deja guardar), así que se toma como «sin descuento».
  const discount = discountInputFromForm(formData, parseMoney);
  const validDiscount = discount !== "invalid" ? discount : null;
  return {
    vehicleId,
    startAt,
    endAt,
    clientName: emptyToNull(formData.get("clientName")),
    note: emptyToNull(formData.get("note")),
    estimatedTotal,
    pickupPlaceId: placeName(pickupPlaceId) != null ? pickupPlaceId : null,
    pickupPlaceName: placeName(pickupPlaceId),
    returnPlaceId: placeName(returnPlaceId) != null ? returnPlaceId : null,
    returnPlaceName: placeName(returnPlaceId),
    deliveryFee: fee != null && fee > 0 ? fee : null,
    extras,
    discountPercent: validDiscount?.mode === "percent" ? validDiscount.value : null,
    discountAmount: validDiscount?.mode === "amount" ? validDiscount.value : null,
    currency,
    fxRate,
    conversationId: emptyToNull(formData.get("conversationId")),
  };
}

export type CreateQuoteResult = { id: string; whatsapp?: SendQuoteWhatsAppResult };

/** `send=true` ("Guardar y enviar por WhatsApp") manda el presupuesto a la
 *  conversación vinculada apenas se guarda. Si el envío falla (ventana de
 *  24hs cerrada, error de Chakra) el presupuesto queda guardado igual y el
 *  motivo vuelve en `whatsapp` para mostrarlo en el mismo modal. */
export async function createQuote(formData: FormData, send = false): Promise<CreateQuoteResult | { error: string }> {
  const user = await requireUser();
  const data = await parseQuoteForm(formData);
  if ("error" in data) return data;
  const quote = await createRentalQuote(data, user.id, displayName(user));
  revalidatePath("/calendar");
  if (!send) return { id: quote.id };
  return { id: quote.id, whatsapp: await sendQuoteWhatsApp(quote.id) };
}

export async function updateQuote(id: string, formData: FormData): Promise<{ error?: string }> {
  const user = await requireUser();
  const data = await parseQuoteForm(formData);
  if ("error" in data) return data;
  await updateRentalQuote(id, data, user);
  revalidatePath("/calendar");
  return {};
}

export async function deleteQuote(id: string) {
  await requireUser();
  await deleteRentalQuote(id);
  revalidatePath("/calendar");
}

/** "Liberar ahora" de un link de reserva del bot (v172): vence la pre-reserva
 *  ya mismo para que el auto vuelva a estar libre. El presupuesto queda (se
 *  dibuja como "Link vencido" 24 h). Abierto a cualquier usuario, igual que
 *  borrar un presupuesto. */
export async function releaseBookingHold(id: string): Promise<{ error?: string }> {
  await requireUser();
  const now = new Date();
  const res = await prisma.rentalQuote.updateMany({
    where: { id, bookingToken: { not: null }, bookedRentalId: null, holdUntil: { gt: now } },
    data: { holdUntil: now },
  });
  if (res.count === 0) return { error: "La pre-reserva ya no estaba activa (venció o se reservó en la web)." };
  revalidatePath("/calendar");
  return {};
}
