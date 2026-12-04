import type { GeneralConditions } from "@/lib/condition-lines";
import { formatArs } from "@/lib/contract";

/**
 * Plantillas rápidas de arranque y sus datos variables. Puro, sin `server-only`.
 *
 * Los importes van como `{dato}` y se completan al usar la plantilla con lo
 * cargado en Configuración → Condiciones: una plantilla vieja nunca manda un
 * precio viejo. Lo que el sistema no sabe queda como `[completar: …]`, y un
 * mensaje con eso adentro no se puede enviar (ver `hasBlank`).
 */
export const BASE_QUICK_REPLIES: { shortcut: string; text: string }[] = [
  {
    shortcut: "requisitos",
    text: `Para retirar el auto necesitás:
• Licencia de conducir vigente
• DNI o pasaporte
• Tarjeta de crédito para la garantía

La garantía se devuelve entre 24 y 48 horas hábiles después de la devolución, una vez revisado el auto.`,
  },
  {
    shortcut: "pagos",
    text: `Podés pagar con:
• Transferencia bancaria en Argentina
• Mercado Pago
• Tarjeta de crédito o débito, desde nuestra página web
• Transferencia internacional (SWIFT)
• Criptomonedas
• Efectivo`,
  },
  {
    shortcut: "seguro",
    text: `El seguro del auto tiene una franquicia de {franquicia}. Con la mejora de seguro baja a {franquicia_reducida}.`,
  },
  {
    shortcut: "provincia",
    text: `Podés viajar fuera de Mendoza: solo avisanos con anticipación.

Para cruzar a Chile hace falta un permiso. Avisanos al menos 24 horas antes del retiro para gestionarlo; el costo se confirma al hacer el trámite.`,
  },
  {
    shortcut: "km",
    text: `El alquiler incluye {km_dia} km por día. Cada km extra sale {km_extra}.`,
  },
  {
    shortcut: "licencia",
    text: `Sobre las licencias de otros países: [completar: qué licencias extranjeras se aceptan y si hace falta la internacional]. Traé también tu pasaporte.`,
  },
  {
    shortcut: "butaca",
    text: `Para viajar con chicos tenemos [completar: butaca, silla de bebé o alzador, y el precio]. Decinos la edad y te la dejamos reservada.`,
  },
];

/** Datos que se pueden usar en una plantilla, para mostrarlos en el editor. */
export const QUICK_REPLY_FIELDS = ["franquicia", "franquicia_reducida", "km_dia", "km_extra"] as const;

function deductible(car: number | null | undefined, truck: number | null | undefined): string | null {
  if (car == null) return null;
  return truck == null || truck === car ? formatArs(car) : `${formatArs(car)} en autos y ${formatArs(truck)} en camionetas`;
}

/** Reemplaza cada `{dato}` por su valor vigente; si no está cargado, deja un `[completar: …]`. */
export function fillQuickReply(text: string, conditions: GeneralConditions | null): string {
  const values: Record<(typeof QUICK_REPLY_FIELDS)[number], string | null> = {
    franquicia: deductible(conditions?.deductible, conditions?.truck?.deductible),
    franquicia_reducida: deductible(conditions?.deductibleReduced, conditions?.truck?.deductibleReduced),
    km_dia: conditions?.kmPerDay != null ? String(conditions.kmPerDay) : null,
    km_extra: conditions?.extraKmRate != null ? formatArs(conditions.extraKmRate) : null,
  };
  return QUICK_REPLY_FIELDS.reduce(
    (out, field) => out.replaceAll(`{${field}}`, values[field] ?? `[completar: ${field.replaceAll("_", " ")}]`),
    text,
  );
}

/** ¿Quedó algún `[completar…]` sin resolver? */
export function hasBlank(text: string): boolean {
  return /\[\s*completar/i.test(text);
}
