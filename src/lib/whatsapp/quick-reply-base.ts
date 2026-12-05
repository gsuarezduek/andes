/**
 * Plantillas rápidas de arranque. Puro, sin `server-only`.
 *
 * Los importes van como variables `{{dato}}` (ver `template-vars.ts`) y se
 * completan al usar la plantilla: una plantilla vieja nunca manda un precio
 * viejo. Lo que el sistema no sabe queda como `[completar: …]`, y un mensaje
 * con eso adentro no se puede enviar (ver `hasBlank`).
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
    text: `El seguro del auto tiene una franquicia de {{franquicia}}. Con la mejora de seguro baja a {{franquicia_reducida}}.`,
  },
  {
    shortcut: "provincia",
    text: `Podés viajar fuera de Mendoza: solo avisanos con anticipación.

Para cruzar a Chile hace falta un permiso. Avisanos al menos 24 horas antes del retiro para gestionarlo; el costo se confirma al hacer el trámite.`,
  },
  {
    shortcut: "km",
    text: `El alquiler incluye {{km_incluidos}} km por día. Cada km extra sale {{km_extra}}.`,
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

/** ¿Quedó algún `[completar…]` sin resolver? */
export function hasBlank(text: string): boolean {
  return /\[\s*completar/i.test(text);
}
