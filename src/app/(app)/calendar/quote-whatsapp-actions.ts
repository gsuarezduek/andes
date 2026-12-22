"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { prisma } from "@/lib/prisma";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { quoteBillableDays, quotePricePerDay } from "@/lib/quote-estimate";
import { buildConditionLines } from "@/lib/condition-lines";
import { deductibleConditions, deductiblesFor } from "@/lib/contract";
import { renderQuoteMessage } from "@/lib/whatsapp/quote-message";
import { formatExtrasLine, parseQuoteExtras, quoteExtrasTotal } from "@/lib/quote-extras";
import { DEFAULT_LONG_RENTAL_TIERS, parseLongRentalTiers } from "@/lib/long-rental-discount";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
import {
  formatDeliveryLines,
  formatPriceOptionsBlock,
  formatPriceOptionsInline,
  quotePriceOptions,
} from "@/lib/quote-price-options";
import { isSessionWindowOpen } from "@/lib/whatsapp/conversations";
import { quoteDiscountInput } from "@/lib/agreed-discount";
import { sendTextMessage } from "@/lib/whatsapp/send";
import { adjustmentsIn, USD_QUOTE_NOTE } from "@/lib/usd-pricing/quote";

/** `kind` distingue "avisá al cliente a mano" (sin vincular / ventana cerrada,
 *  aviso ámbar en la UI) de una falla real de envío (rojo). */
export type SendQuoteWhatsAppResult = {
  error?: string;
  kind?: "no_conversation" | "window_closed" | "failed";
  sent?: boolean;
};

const WINDOW_CLOSED_MESSAGE =
  "Pasaron más de 24 horas desde el último mensaje del cliente — no se puede mandar directo desde Andes. Enviá la propuesta por WhatsApp Web o desde el celular.";

/**
 * Manda el presupuesto por WhatsApp a la conversación vinculada, como texto
 * libre — solo funciona dentro de la ventana de 24hs (decisión del dueño: sin
 * plantillas aprobadas por Meta, en la práctica el presupuesto casi siempre
 * se manda con la conversación ya abierta). Abierto a cualquier rol — mandar
 * el mensaje no modifica el presupuesto, mismo criterio que el compositor de
 * `/whatsapp/[id]` (`sendMessage`, requireUser).
 */
export async function sendQuoteWhatsApp(quoteId: string): Promise<SendQuoteWhatsAppResult> {
  const user = await requireUser();

  const quote = await prisma.rentalQuote.findUniqueOrThrow({
    where: { id: quoteId },
    include: { vehicle: { select: { brand: true, model: true, isTruck: true } } },
  });

  if (!quote.conversationId) {
    return { error: "Vinculá una conversación de WhatsApp antes de enviar.", kind: "no_conversation" };
  }

  const conversation = await prisma.whatsAppConversation.findUniqueOrThrow({
    where: { id: quote.conversationId },
    select: { lastInboundAt: true },
  });
  if (!isSessionWindowOpen(conversation.lastInboundAt)) {
    return { error: WINDOW_CLOSED_MESSAGE, kind: "window_closed" };
  }

  const [conditions, settings, webAdjustments] = await Promise.all([
    prisma.conditionSettings.findUnique({ where: { id: 1 } }),
    prisma.whatsAppSettings.findUnique({ where: { id: 1 } }),
    getPaymentPriceAdjustments(),
  ]);
  // Presupuesto en dólares (v275): todos sus montos ya están en dólares; un
  // ajuste de monto fijo del medio de pago (en pesos) se pasa con el dólar
  // guardado en el presupuesto.
  const currency = quote.currency;
  const priceAdjustments = adjustmentsIn(webAdjustments, currency, quote.fxRate != null ? Number(quote.fxRate) : null);

  const days = quoteBillableDays(quote.startAt, quote.endAt);
  const total = quote.estimatedTotal != null ? Number(quote.estimatedTotal) : null;
  const perDay = quotePricePerDay(total, days);
  // El total del presupuesto es el de lista: con descuentos por medio de pago
  // (VikRentCar), el mensaje da primero el precio con descuento aclarando con
  // qué medios, y el de lista para el resto.
  // El traslado entra en el total de cada forma de pago, con su descuento.
  const deliveryFee = quote.deliveryFee != null ? Number(quote.deliveryFee) : 0;
  // Descuento por alquiler largo (Configuración → Condiciones): ya entra en cada opción.
  const longRentalTiers = conditions ? parseLongRentalTiers(conditions.longRentalTiers) : DEFAULT_LONG_RENTAL_TIERS;
  // Extras de la web (v230): como el traslado, una línea y dentro de cada total.
  const extras = parseQuoteExtras(quote.extras);
  const charges = deliveryFee + quoteExtrasTotal(extras);
  // Descuento acordado (v249): ya va dentro de cada opción, con su línea.
  const discount = quoteDiscountInput(quote.discountPercent, quote.discountAmount);
  const priceOptions =
    total != null ? quotePriceOptions(total, days, priceAdjustments, charges, longRentalTiers, discount, currency) : [];
  const extrasLine = formatExtrasLine(extras, currency);
  const deliveryLines = [
    ...formatDeliveryLines(quote.pickupPlaceName, quote.returnPlaceName, deliveryFee, currency),
    ...(extrasLine ? [extrasLine] : []),
  ];
  const conditionLines = buildConditionLines(
    conditions
      ? {
          kmPerDay: conditions.kmPerDay,
          extraKmRate: conditions.extraKmRate != null ? Number(conditions.extraKmRate) : null,
          // Franquicia del auto presupuestado: las camionetas tienen la suya.
          ...deductiblesFor(quote.vehicle.isTruck, deductibleConditions(conditions)),
        }
      : null,
  );

  const message = renderQuoteMessage(settings?.budgetMessageTemplate ?? null, {
    auto: vehicleBrandModel(quote.vehicle),
    dias: String(days),
    precioDia: (perDay != null ? formatPriceOptionsInline(priceOptions, "perDay", currency) : null) ?? "a confirmar",
    total: formatPriceOptionsInline(priceOptions, "total", currency) ?? "a confirmar",
    precios: [
      ...deliveryLines,
      priceOptions.length > 0 ? formatPriceOptionsBlock(priceOptions, discount, currency) : "💵 Total: a confirmar",
      ...(currency === "usd" ? [USD_QUOTE_NOTE] : []),
    ].join("\n"),
    condiciones: conditionLines.length > 0 ? `Condiciones:\n${conditionLines.join("\n")}` : "",
    cliente: quote.clientName ? ` ${quote.clientName}` : "",
  });

  try {
    await sendTextMessage(quote.conversationId, message, user.id, displayName(user));
  } catch {
    return { error: "No se pudo enviar el mensaje. Intentá de nuevo.", kind: "failed" };
  }

  revalidatePath(`/whatsapp/${quote.conversationId}`);
  return { sent: true };
}
