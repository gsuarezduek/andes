import "server-only";
import { prisma } from "@/lib/prisma";
import { formatArs } from "@/lib/contract";
import { formatDateInput } from "@/lib/datetime";
import { addDaysToKey } from "@/lib/rooms/ical";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { transmissionLabel, vehicleTransmission, vehicleTypeLabel } from "@/lib/vehicle-specs";
import { getPaymentPriceAdjustments } from "@/lib/payment-price-adjustments";
import { estimateBotQuote, type BotQuotePrice } from "@/lib/whatsapp/bot/availability";

/**
 * Lista de precios de referencia por modelo para el bot (v156), armada desde
 * la flota de Andes (/vehicles) en vez de escrita a mano en Políticas: precio
 * de lista de 1 día de hoy (el mismo cálculo que `check_availability` y las
 * plantillas `{{precio:…}}`), con caja y tipo de cada modelo.
 */
export type PriceListModel = {
  label: string;
  gearbox: string | null;
  type: string | null;
  /** Precios de 1 día hoy; null si el modelo no tiene tarifa (no se lista). */
  prices: BotQuotePrice[] | null;
};

export function buildPriceListBlock(all: PriceListModel[]): string | null {
  // Un modelo sin tarifa no se ofrece (ej. un placeholder "o similar").
  const models = all.filter((m) => m.prices && m.prices.length > 0);
  if (models.length === 0) return null;
  const lines = models.map((m) => {
    const specs = [m.gearbox ? `caja ${m.gearbox.toLowerCase()}` : null, m.type].filter(Boolean).join(", ");
    const prices = m.prices!;
    const perDay = (p: BotQuotePrice) => `${formatArs(p.pricePerDay ?? p.total)} por día`;
    const price =
      prices.length === 1 ? perDay(prices[0]) : prices.map((p) => `${perDay(p)} ${p.paymentMethods}`).join(" / ");
    return `- ${m.label}${specs ? ` (${specs})` : ""}: ${price}`;
  });
  return `Lista de precios de referencia por modelo (precio de 1 día, hoy; sale de la flota cargada en el sistema y manda sobre cualquier lista de autos o precios escrita en las políticas o documentos). Usala para orientar cuando el cliente pregunta precios sin fechas o qué autos hay (automáticos, SUV, camionetas). Con fechas, cotizá siempre con check_availability: el precio cambia según la temporada y la cantidad de días. Un SUV no es una camioneta.\n${lines.join("\n")}`;
}

export async function getBotPriceList(now = new Date()): Promise<string | null> {
  const [vehicles, seasons, priceAdjustments] = await Promise.all([
    prisma.vehicle.findMany({
      where: { archivedAt: null },
      select: { brand: true, model: true, name: true, dailyRate: true, wpCarId: true, transmission: true, isSuv: true, isTruck: true },
    }),
    prisma.seasonRate.findMany({ select: { fromSeconds: true, toSeconds: true, year: true, diffPercent: true, carIds: true } }),
    getPaymentPriceAdjustments(),
  ]);
  const seasonRows = seasons.map((s) => ({ ...s, diffPercent: Number(s.diffPercent) }));
  const today = formatDateInput(now);
  const byLabel = new Map<string, PriceListModel & { sort: number }>();
  for (const v of vehicles) {
    const label = vehicleBrandModel(v);
    const dailyRate = v.dailyRate != null ? Number(v.dailyRate) : null;
    const quote =
      dailyRate != null
        ? estimateBotQuote({
            dailyRate,
            wpCarId: v.wpCarId,
            seasonRows,
            startDate: today,
            endDate: addDaysToKey(today, 1),
            now,
            priceAdjustments,
          })
        : null;
    const prev = byLabel.get(label);
    if (prev && prev.prices) continue; // ya hay una unidad de ese modelo con precio
    byLabel.set(label, {
      label,
      gearbox: transmissionLabel(vehicleTransmission(v)),
      type: vehicleTypeLabel(v),
      prices: quote?.prices ?? null,
      sort: quote?.listTotal ?? Infinity,
    });
  }
  return buildPriceListBlock([...byLabel.values()].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label)));
}
