/**
 * Link a la orden en el admin de VikRentCar (WordPress). VikRentCar sigue
 * usando el patrón de query string "legado" de Joomla (`option=com_vikrentcar`)
 * aunque hoy corre como plugin de WordPress — verificado contra una orden real.
 */
export function vikrentcarOrderUrl(siteUrl: string, wpBookingId: number): string {
  return `${siteUrl.replace(/\/$/, "")}/wp-admin/admin.php?option=com_vikrentcar&task=editorder&cid%5B0%5D=${wpBookingId}`;
}

/** Lo que hace falta leer de una reserva para `webOrderNumber`. */
export const WEB_ORDER_SELECT = {
  wpBookingId: true,
  webHold: { select: { wpOrderId: true } },
} as const;

/**
 * Número de la orden de VikRentCar de una reserva: la de la web
 * (`wpBookingId`) o, en una reserva manual publicada en la web (v201), la
 * orden que ocupa el auto (null si se liberó). Se muestra igual en las dos
 * (v246).
 */
export function webOrderNumber(r: {
  wpBookingId: number | null;
  webHold?: { wpOrderId: number | null } | null;
}): number | null {
  return r.wpBookingId ?? r.webHold?.wpOrderId ?? null;
}
