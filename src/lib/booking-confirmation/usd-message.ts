/**
 * Los datos de una reserva en dólares, como texto para mandarle al cliente por
 * WhatsApp (v276). Pura y sin `server-only`.
 *
 * Regla (decisión del dueño): se convierte el precio de la reserva. Total,
 * pagado y saldo son los mismos que muestran la reserva y el comprobante
 * (`computeRentalPayments`, en pesos) pasados a dólares con el dólar de
 * precios de hoy (no el de Caja), en dólares enteros. Para que las cuentas
 * cierren, el saldo es total − pagado en dólares (salvo un saldo condonado,
 * que se convierte aparte). La reserva no cambia: sigue en pesos.
 *
 * Fechas, lugares, vehículo y días salen de `buildConfirmationData`, igual que
 * en el comprobante (nunca el apodo interno del auto).
 *
 * Una reserva que ya está en dólares (v277) no se convierte: manda sus
 * importes tal cual, sin la aclaración de la cotización.
 */
import { formatMoney } from "@/lib/contract";
import { computeRentalPayments } from "@/lib/rental-payments";
import { arsToUsd } from "@/lib/usd-pricing/quote";
import { buildConfirmationData, type ConfirmationRentalInput } from "./data";
import type { ConfirmationLocale } from "./dictionary";

export type UsdRentalMessage = { text: string } | { error: string };

/** Primer nombre del cliente, para el saludo. */
function firstName(clientName: string): string {
  return clientName.trim().split(/\s+/)[0] ?? "";
}

export function buildUsdRentalMessage(
  rental: ConfirmationRentalInput,
  locale: ConfirmationLocale,
  rate: number | null,
): UsdRentalMessage {
  if (rate == null || !(rate > 0)) {
    return { error: "No hay dólar de precios (Vehículos → Tarifas → Precios en USD)." };
  }
  const { totalRef, paidSoFar, balance, currency } = computeRentalPayments(rental);
  if (totalRef == null || totalRef <= 0) return { error: "La reserva no tiene precio cargado." };
  const native = currency === "usd";
  // Pesos → dólares enteros al dólar de hoy; una reserva en dólares, tal cual.
  const toUsd = (n: number) => (native ? n : arsToUsd(n, rate)!);

  const data = buildConfirmationData(rental, locale);
  const t = data.t;
  const usd = (n: number) => formatMoney(n, "usd");

  const totalUsd = toUsd(totalRef);
  const paid = paidSoFar != null && paidSoFar > 0 ? paidSoFar : 0;
  const paidUsd = paid > 0 ? toUsd(paid) : 0;
  const balanceArs = balance != null ? Math.max(0, balance) : Math.max(0, totalRef - paid);
  // Sin condonación, el saldo en pesos es total − pagado: en dólares se resta
  // igual, así «Total − Pagado = Saldo» cierra en el mensaje.
  const plainBalance = Math.abs(balanceArs - Math.max(0, totalRef - paid)) < 1;
  const balanceUsd = balanceArs <= 0 ? 0 : plainBalance ? Math.max(0, totalUsd - paidUsd) : toUsd(balanceArs);

  const where = (when: string, place: string | null) => (place ? `${when} · ${place}` : when);
  const lines = [
    t.usdIntro(firstName(rental.clientName), data.number),
    "",
    ...(data.vehicle ? [`🚗 ${data.vehicle}`] : []),
    `📍 ${t.pickup}: ${where(data.pickup.when, data.pickup.place)}`,
    `📍 ${t.dropoff}: ${where(data.dropoff.when, data.dropoff.place)}`,
    ...(data.days ? [`📅 ${data.days}`] : []),
    `💵 ${t.total}: ${usd(totalUsd)}`,
    ...(paidUsd > 0 ? [`✅ ${t.paid}: ${usd(paidUsd)}`] : []),
    balanceUsd > 0 ? `💳 ${t.balance}: ${usd(balanceUsd)}` : `✅ ${t.usdPaidInFull}`,
    // La cotización, con el formato del idioma del cliente («$ 1.705», «ARS 1,705»).
    ...(native
      ? []
      : [
          "",
          t.usdNote(
            new Intl.NumberFormat(t.weekdayLocale, { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(
              rate,
            ),
          ),
        ]),
  ];
  return { text: lines.join("\n") };
}
