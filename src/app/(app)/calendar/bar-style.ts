import type { RentalStatus } from "@prisma/client";
import type { CalendarBar, CalendarQuoteBar, RoomCalendarBar } from "@/lib/calendar";
import { formatTime } from "@/lib/datetime";
import { rentalStatusDisplay, paymentBorderClass } from "@/lib/rental-ui";

/** Etiqueta de estado para el tooltip: la "oficial" (src/lib/rental-ui), la
 *  misma que se usa en el listado de Alquileres y el detalle del alquiler. */
export function statusLabel(bar: CalendarBar): string {
  return rentalStatusDisplay(bar.status as RentalStatus, bar.confirmed).label;
}

/** Clases de color de la barra según estado (ver leyenda en la página). */
export function barClasses(bar: CalendarBar): string {
  switch (bar.status) {
    case "cancelled":
      return "bg-red-600/90 text-white hover:bg-red-600 hover:ring-red-300";
    case "active":
      return "bg-emerald-600/90 text-white hover:bg-emerald-600 hover:ring-emerald-300";
    case "finished":
      return "bg-slate-400/90 text-white hover:ring-slate-300";
    case "out_of_service":
      return "bg-blue-600/90 text-white hover:bg-blue-600 hover:ring-blue-300";
    default: // reserved
      return bar.confirmed
        ? "bg-amber-400 text-amber-950 hover:bg-amber-400/90 hover:ring-amber-300" // Confirmado (pagado)
        : "bg-orange-500 text-white hover:bg-orange-500/90 hover:ring-orange-300"; // Pendiente (sólido)
  }
}

/** Borde izquierdo según el pago (ver `paymentAccent` en src/lib/rental-payments.ts). */
export function paymentBorderClasses(bar: CalendarBar): string {
  return paymentBorderClass(bar.paymentAccent);
}

/** Clases de la barra de presupuesto (borrador, ver src/lib/rental-quotes.ts)
 *  — mismo naranja que "Pendiente" (una consulta todavía sin confirmar),
 *  pero punteado y más transparente: Pendiente es sólido, esto no es una
 *  reserva real. */
export function quoteBarClasses(link?: CalendarQuoteBar["link"]): string {
  // Pre-reserva del link de reserva del bot (v172): bloquea el auto mientras
  // dura, así que se dibuja con borde sólido (más cerca de "Pendiente").
  if (link?.status === "active" && !link.isTest) {
    return "border-2 border-solid border-orange-500 bg-orange-500/40 text-orange-950 hover:bg-orange-500/50 dark:text-orange-100";
  }
  if (link?.status === "expired" || link?.isTest) {
    return "border-2 border-dashed border-slate-400 bg-slate-400/15 text-slate-600 hover:bg-slate-400/25 dark:text-slate-300";
  }
  return "border-2 border-dashed border-orange-500 bg-orange-500/20 text-orange-800 hover:bg-orange-500/30 dark:text-orange-200";
}

/** Chip del tooltip/detalle de presupuesto (mismo criterio que `chipClasses`). */
export function quoteChipClasses(link?: CalendarQuoteBar["link"]): string {
  if (link?.status === "expired" || link?.isTest) return "bg-slate-500/20 text-slate-600 dark:text-slate-300";
  return "bg-orange-500/20 text-orange-700 dark:text-orange-400";
}

/** Texto del chip: "Presupuesto", "Pendiente de pago" o "Link vencido" (v172). */
export function quoteChipLabel(link?: CalendarQuoteBar["link"]): string {
  if (!link) return "Presupuesto";
  if (link.isTest) return "Link de prueba";
  return link.status === "active" ? "Pendiente de pago" : "Link vencido";
}

/** Etiqueta corta de la barra de un link de reserva (null si es un presupuesto común). */
export function bookingLinkBarLabel(link: CalendarQuoteBar["link"]): string | null {
  if (!link) return null;
  if (link.isTest) return link.status === "active" ? "Prueba · link del simulador" : "Prueba · link vencido";
  if (link.status === "active") {
    return `🔒 Pendiente de pago${link.holdUntil ? ` · hasta ${formatTime(link.holdUntil)}` : ""}`;
  }
  return "Link vencido";
}

/** Clases del chip de estado en el tooltip (fondo suave + texto). */
export function chipClasses(bar: CalendarBar): string {
  switch (bar.status) {
    case "cancelled":
      return "bg-red-500/20 text-red-700 dark:text-red-400";
    case "active":
      return "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400";
    case "finished":
      return "bg-slate-500/20 text-slate-600 dark:text-slate-300";
    case "out_of_service":
      return "bg-blue-500/20 text-blue-700 dark:text-blue-400";
    default: // reserved
      return bar.confirmed
        ? "bg-amber-500/20 text-amber-700 dark:text-amber-500"
        : "bg-orange-500/20 text-orange-700 dark:text-orange-400";
  }
}

/** Color de una estadía de habitación: un solo color para cualquier procedencia
 *  (Airbnb/Booking/directa ya se distinguen por texto en el tooltip) + gris para
 *  un bloqueo — para no sumar más colores a los que ya usan los autos. */
export function roomBarClasses(bar: RoomCalendarBar): string {
  if (bar.isBlock) return "bg-slate-500/70 text-white hover:ring-slate-300";
  return "bg-teal-600 text-white hover:bg-teal-600/90 hover:ring-teal-300";
}

/** Chip del tooltip de una estadía (fondo suave + texto). */
export function roomChipClasses(bar: RoomCalendarBar): string {
  if (bar.isBlock) return "bg-slate-500/20 text-slate-600 dark:text-slate-300";
  return "bg-teal-500/20 text-teal-700 dark:text-teal-400";
}
