/**
 * Datos de la confirmación de reserva (PDF para el cliente). Pura y sin
 * `server-only`: la testean los unit tests.
 *
 * Reglas (decisiones del dueño, v173):
 * - Total, pagado y saldo salen de `computeRentalPayments`, lo mismo que
 *   muestra el detalle de la reserva: nunca se recalculan acá.
 * - Desglose de precios solo con lo que Andes tiene (días × tarifa, packs de
 *   km, extras, extensiones cobradas). Si esas líneas no suman el total (por
 *   ejemplo, porque el total de VikRentCar incluye traslado o descuentos que
 *   Andes no guarda), no se muestra el desglose: solo días y total. Nunca se
 *   inventa una línea de traslado ni de descuento.
 * - Sin categoría del vehículo (Andes no la guarda).
 * - Reserva manual (sin orden de VikRentCar): código corto interno.
 * - Solo lee los campos de abajo: notas del equipo, info de la reserva
 *   (`bookingNote`), documentos y medios de pago nunca llegan al PDF.
 */

import type { Rental } from "@prisma/client";
import { APP_TIME_ZONE, formatDate, formatTime } from "@/lib/datetime";
import { computeRentalPayments } from "@/lib/rental-payments";
import { KM_PACK_SIZE, formatMoney, kmPackAmount, roundMoney, type ContractPricing } from "@/lib/contract";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { readAgreedDiscount } from "@/lib/agreed-discount";
import {
  getConfirmationDictionary,
  type ConfirmationDictionary,
  type ConfirmationLocale,
} from "./dictionary";

/** Campos de la reserva que lee la confirmación (y ninguno más). */
export const CONFIRMATION_RENTAL_SELECT = {
  id: true,
  wpBookingId: true,
  status: true,
  bookingConfirmed: true,
  bookingCreatedAt: true,
  createdAt: true,
  clientName: true,
  startAt: true,
  endAt: true,
  bookingPickupPlace: true,
  bookingReturnPlace: true,
  bookingDays: true,
  bookingPricePerDay: true,
  bookingAccessories: true,
  bookingAccessoriesAmount: true,
  bookingKmPacks: true,
  bookingKmPackPrice: true,
  bookingModel: true,
  bookingTotal: true,
  bookingPaid: true,
  pricing: true,
  vehicle: { select: { brand: true, model: true } },
  extensions: { select: { extraDays: true, amount: true } },
} as const;

export type ConfirmationRentalInput = Pick<
  Rental,
  | "id"
  | "wpBookingId"
  | "status"
  | "bookingConfirmed"
  | "bookingCreatedAt"
  | "createdAt"
  | "clientName"
  | "startAt"
  | "endAt"
  | "bookingPickupPlace"
  | "bookingReturnPlace"
  | "bookingDays"
  | "bookingPricePerDay"
  | "bookingAccessories"
  | "bookingAccessoriesAmount"
  | "bookingKmPacks"
  | "bookingKmPackPrice"
  | "bookingModel"
  | "bookingTotal"
  | "bookingPaid"
  | "pricing"
> & {
  vehicle: { brand: string; model: string } | null;
  extensions: { extraDays: number; amount: { toString(): string } | number | null }[];
};

export type ConfirmationMoneyLine = { label: string; amount: string };

export type ConfirmationData = {
  t: ConfirmationDictionary;
  number: string;
  statusLabel: string;
  createdDate: string;
  clientName: string;
  vehicle: string | null;
  pickup: { when: string; place: string | null };
  dropoff: { when: string; place: string | null };
  days: string | null;
  /** Desglose (vacío si no cierra contra el total). */
  priceLines: ConfirmationMoneyLine[];
  /** Descuento acordado (v248), ya restado del total. Va arriba del total, haya desglose o no. */
  discount: ConfirmationMoneyLine | null;
  total: string | null;
  paid: string | null;
  balance: string | null;
};

/** Número de reserva: la orden de VikRentCar, o un código corto interno si es manual. */
export function confirmationNumber(r: Pick<Rental, "id" | "wpBookingId">): string {
  return r.wpBookingId != null ? String(r.wpBookingId) : r.id.slice(-6).toUpperCase();
}

export function confirmationFileName(number: string, locale: ConfirmationLocale): string {
  return `confirmacion-${number.replace(/[^A-Za-z0-9-]/g, "")}-${locale}.pdf`;
}

function num(v: { toString(): string } | number | null | undefined): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** "Domingo 27/12/2026 · 16:00 hs" en hora de Mendoza. */
function formatWhen(date: Date, t: ConfirmationDictionary): string {
  const weekday = new Intl.DateTimeFormat(t.weekdayLocale, { timeZone: APP_TIME_ZONE, weekday: "long" }).format(date);
  const time = t.timeSuffix ? `${formatTime(date)} ${t.timeSuffix}` : formatTime(date);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${formatDate(date)} · ${time}`;
}

export function buildConfirmationData(rental: ConfirmationRentalInput, locale: ConfirmationLocale): ConfirmationData {
  const t = getConfirmationDictionary(locale);
  const pricing = rental.pricing as ContractPricing | null;
  const { hasContract, totalRef, paidSoFar, balance, currency } = computeRentalPayments(rental);
  // Reserva en dólares (v277): todos los importes del contrato son US$.
  const formatArs = (n: number) => formatMoney(n, currency);

  // Extensiones ya cobradas: sumaron su importe a `pricing.total` (ver
  // `addToContractTotal`) pero no tocan `pricing.days`.
  const extensions = rental.extensions
    .map((e) => ({ extraDays: e.extraDays, amount: num(e.amount) }))
    .filter((e): e is { extraDays: number; amount: number } => e.amount != null);
  const extensionDays = extensions.reduce((a, e) => a + e.extraDays, 0);

  // Con contrato cargado en la entrega manda el contrato; antes, la referencia de VikRentCar.
  // Un contrato cargado antes de la entrega («Editar precio», alta con
  // descuento) puede no traer días ni tarifa: se completan con la reserva.
  const baseDays = hasContract ? (pricing!.days ?? rental.bookingDays) : rental.bookingDays;
  const dailyRate = hasContract ? (pricing!.dailyRate ?? num(rental.bookingPricePerDay)) : num(rental.bookingPricePerDay);
  const days = hasContract && pricing!.days != null ? pricing!.days + extensionDays : (rental.bookingDays ?? pricing?.days ?? null);

  const lines: { label: string; amount: number }[] = [];
  if (baseDays != null && baseDays > 0 && dailyRate != null && dailyRate > 0) {
    lines.push({ label: t.rentalLine(baseDays, formatArs(dailyRate)), amount: roundMoney(baseDays * dailyRate) });
    if (hasContract) {
      const packs = pricing!.unlimitedKm ? null : kmPackAmount(pricing!);
      if (packs != null && packs > 0) {
        lines.push({ label: t.kmPacksLine(Math.round(pricing!.kmPacks ?? 0), KM_PACK_SIZE), amount: packs });
      }
      if (pricing!.accessoriesAmount != null && pricing!.accessoriesAmount > 0) {
        lines.push({ label: pricing!.accessoriesDesc?.trim() || t.extras, amount: pricing!.accessoriesAmount });
      }
      if (pricing!.earlyPickupCharge != null && pricing!.earlyPickupCharge > 0) {
        lines.push({ label: t.earlyPickupLine, amount: pricing!.earlyPickupCharge });
      }
      for (const e of extensions) lines.push({ label: t.extensionLine(e.extraDays), amount: e.amount });
    } else {
      // Packs de km de la reserva (v209): antes iban dentro de los accesorios.
      const packPrice = num(rental.bookingKmPackPrice);
      if (rental.bookingKmPacks != null && rental.bookingKmPacks > 0 && packPrice != null && packPrice > 0) {
        lines.push({
          label: t.kmPacksLine(rental.bookingKmPacks, KM_PACK_SIZE),
          amount: roundMoney(rental.bookingKmPacks * packPrice),
        });
      }
      const acc = num(rental.bookingAccessoriesAmount);
      if (acc != null && acc > 0) lines.push({ label: rental.bookingAccessories?.trim() || t.extras, amount: acc });
    }
  }
  // Descuento acordado (v248): el total ya lo trae restado.
  const agreed = readAgreedDiscount(rental.pricing);
  const discountAmount = agreed?.amount ?? 0;
  const linesSum = lines.reduce((a, l) => a + l.amount, 0) - discountAmount;
  const breakdownCloses = totalRef != null && lines.length > 0 && Math.abs(linesSum - totalRef) < 1;
  const discountDetail = agreed
    ? [agreed.label, agreed.percent != null ? `${agreed.percent.toLocaleString(t.weekdayLocale)} %` : null]
        .filter(Boolean)
        .join(", ") || null
    : null;

  const status = rental.status === "reserved" ? (rental.bookingConfirmed ? "confirmed" : "pending") : rental.status;

  return {
    t,
    number: confirmationNumber(rental),
    statusLabel: t.statusLabels[status],
    createdDate: formatDate(rental.bookingCreatedAt ?? rental.createdAt),
    clientName: rental.clientName,
    // Nunca el apodo interno del auto: marca + modelo, o el modelo de la web si no hay unidad.
    vehicle: rental.vehicle ? vehicleBrandModel(rental.vehicle) : (rental.bookingModel ?? null),
    pickup: { when: formatWhen(rental.startAt, t), place: rental.bookingPickupPlace },
    dropoff: { when: formatWhen(rental.endAt, t), place: rental.bookingReturnPlace },
    days: days != null && days > 0 ? t.daysValue(days) : null,
    priceLines: breakdownCloses ? lines.map((l) => ({ label: l.label, amount: formatArs(l.amount) })) : [],
    discount: agreed && totalRef != null ? { label: t.discountLine(discountDetail), amount: `– ${formatArs(discountAmount)}` } : null,
    total: totalRef != null ? formatArs(totalRef) : null,
    paid: paidSoFar != null && paidSoFar > 0 ? formatArs(paidSoFar) : null,
    // Un saldo a favor del cliente no se imprime como "pendiente" negativo.
    balance: balance != null ? formatArs(Math.max(0, balance)) : null,
  };
}
