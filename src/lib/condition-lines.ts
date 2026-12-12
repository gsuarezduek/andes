/**
 * Líneas legibles de las condiciones económicas generales (Configuración →
 * Condiciones) — compartidas entre el prompt del bot de WhatsApp
 * (`src/lib/whatsapp/bot/prompt.ts`) y el mensaje de presupuesto del
 * Calendario (`src/lib/whatsapp/quote-message.ts`). Puro y sin `server-only`
 * a propósito, mismo criterio que `src/lib/quote-estimate.ts`.
 */

import { KM_PACK_MAX, KM_PACK_SIZE } from "@/lib/contract";

export type GeneralConditions = {
  kmPerDay: number | null;
  extraKmRate: number | null;
  deductible: number | null;
  deductibleReduced: number | null;
  /**
   * Franquicia de las camionetas, para el bot (que habla de toda la flota).
   * Si difiere de la de autos, cada línea de franquicia da los dos valores y
   * nombra los modelos que son camioneta. El mensaje de un presupuesto no la
   * pasa: ahí ya viene la franquicia del auto puntual (`deductiblesFor`).
   */
  truck?: { deductible: number | null; deductibleReduced: number | null; models: string[] };
  /**
   * Solo el bot (los mismos valores que las variables de las plantillas,
   * `template-values.ts`): pack de km, hora extra, recargo con tarjeta de la
   * web y entrega en hotel o aeropuerto por tramo (catálogo de VikRentCar).
   */
  kmPack?: { car: number | null; truck: number | null };
  extraHourPercent?: number | null;
  cardSurcharge?: string | null;
  hotelDelivery?: { car: number | null; truck: number | null };
  airportDelivery?: { car: number | null; truck: number | null };
};

/** "$20000" o "$20000 en autos; $35000 en camionetas". */
function carTruckText(car: number, truck: number | null): string {
  return truck == null || truck === car ? `$${car}` : `$${car} en autos; $${truck} en camionetas`;
}

/** "$600000" o, si la de camionetas es otra, "$600000 en autos; $900000 en camionetas (Spin, Amarok)". */
function deductibleText(car: number, truck: number | null | undefined, models: string[] | null): string {
  if (truck == null || truck === car) return `$${car}`;
  const which = models && models.length > 0 ? ` (${models.join(", ")})` : "";
  return `$${car} en autos; $${truck} en camionetas${which}`;
}

export function buildConditionLines(conditions: GeneralConditions | null): string[] {
  if (!conditions) return [];
  const lines: string[] = [];
  if (conditions.kmPerDay != null) lines.push(`Km incluidos por día: ${conditions.kmPerDay} km.`);
  if (conditions.extraKmRate != null) lines.push(`Km extra: $${conditions.extraKmRate} por km.`);
  const truck = conditions.truck;
  if (conditions.deductible != null) {
    lines.push(`Franquicia del seguro: ${deductibleText(conditions.deductible, truck?.deductible, truck?.models ?? null)}.`);
  }
  if (conditions.deductibleReduced != null) {
    // Los modelos ya se nombraron en la línea anterior.
    const models = conditions.deductible != null ? null : (truck?.models ?? null);
    lines.push(
      `Franquicia reducida con "mejora de seguro": ${deductibleText(conditions.deductibleReduced, truck?.deductibleReduced, models)}.`,
    );
  }
  if (conditions.kmPack?.car != null) {
    lines.push(
      `Pack de km adicional (${KM_PACK_SIZE} km c/u, de 1 a ${KM_PACK_MAX} packs por alquiler): ${carTruckText(conditions.kmPack.car, conditions.kmPack.truck)} por pack.`,
    );
  }
  if (conditions.extraHourPercent != null) {
    lines.push(`Hora extra: ${conditions.extraHourPercent}% de la tarifa diaria por cada hora.`);
  }
  if (conditions.cardSurcharge != null) lines.push(`Recargo al pagar con tarjeta en la web: ${conditions.cardSurcharge}.`);
  if (conditions.hotelDelivery?.car != null) {
    lines.push(
      `Entrega o retiro en un hotel de la Ciudad de Mendoza: ${carTruckText(conditions.hotelDelivery.car, conditions.hotelDelivery.truck)} por tramo.`,
    );
  }
  if (conditions.airportDelivery?.car != null) {
    lines.push(
      `Entrega o retiro en el aeropuerto de Mendoza: ${carTruckText(conditions.airportDelivery.car, conditions.airportDelivery.truck)} por tramo (retiro y devolución se cobran por separado).`,
    );
  }
  // Solo el bot pasa `truck`: qué modelos cobran el precio de camioneta (pack de km, traslados), si la
  // franquicia no los nombró ya.
  if (truck && truck.models.length > 0 && !lines.some((l) => l.includes(`(${truck.models.join(", ")})`))) {
    const truckPriced = [conditions.kmPack, conditions.hotelDelivery, conditions.airportDelivery].some(
      (p) => p?.car != null && p.truck != null && p.truck !== p.car,
    );
    if (truckPriced) lines.push(`Cuentan como camioneta: ${truck.models.join(", ")}.`);
  }
  return lines;
}
