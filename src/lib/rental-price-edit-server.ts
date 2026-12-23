import "server-only";
import type { Prisma, Rental } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deductibleConditions, deductiblesFor, formatMoney, type ContractPricing } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { pricingCurrency } from "@/lib/rental-currency";
import { extrasIn } from "@/lib/usd-pricing/quote";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { dayRentFor, extrasForVehicle, parseExtraChoices, resolveExtras, type WebExtra } from "@/lib/rental-price";
import { getWebExtras } from "@/lib/rental-price-catalog";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { agreedDiscountFor, discountInputFromForm, sameDiscount } from "@/lib/agreed-discount";
import {
  choiceLabels,
  extrasAmount,
  initialPriceEdit,
  parseSignedAmount,
  planContractPriceEdit,
  priceEditSummary,
  sameChoices,
  storedRentalPrice,
  type PriceEditInitial,
  type PriceEditRental,
} from "@/lib/rental-price-edit";

/** Campos de la reserva que necesita la edición del precio (v229). */
export type PriceEditSource = Pick<
  Rental,
  | "id"
  | "status"
  | "startAt"
  | "endAt"
  | "pricing"
  | "bookingTotal"
  | "bookingPricePerDay"
  | "bookingDays"
  | "bookingAccessories"
  | "bookingAccessoriesAmount"
  | "bookingInsuranceUpgrade"
  | "bookingKmPacks"
> & { vehicle: { isTruck: boolean } | null };

const num = (v: { toString(): string } | null) => (v != null ? Number(v) : null);

function toPriceEditRental(r: PriceEditSource): PriceEditRental {
  return {
    pricing: r.pricing,
    bookingTotal: num(r.bookingTotal),
    bookingPricePerDay: num(r.bookingPricePerDay),
    bookingDays: r.bookingDays,
    bookingAccessories: r.bookingAccessories,
    bookingAccessoriesAmount: num(r.bookingAccessoriesAmount),
    bookingInsuranceUpgrade: r.bookingInsuranceUpgrade,
    bookingKmPacks: r.bookingKmPacks,
  };
}

/** Se puede editar el precio con la reserva confirmada o con el auto entregado (decisión del dueño). */
export function canEditRentalPrice(status: Rental["status"]): boolean {
  return status === "reserved" || status === "active";
}

/**
 * Lo que necesita el formulario: extras del auto, días, valores iniciales y
 * moneda. En una reserva en dólares (v277) los extras de la web (en pesos) se
 * pasan al dólar con que se pasó la reserva: el mismo en la página y en la
 * acción, así abrir y guardar sin tocar nada no cambia el total.
 */
export function priceEditFormData(
  rental: PriceEditSource,
  catalogExtras: WebExtra[],
): { extras: WebExtra[]; days: number; initial: PriceEditInitial; currency: Currency } {
  const currency = pricingCurrency(rental.pricing);
  const usdRate = (rental.pricing as ContractPricing | null)?.usdRate ?? null;
  const extras = extrasIn(
    extrasForVehicle(catalogExtras, rental.vehicle ? rental.vehicle.isTruck : null),
    currency,
    usdRate,
  );
  const days = quoteBillableDays(rental.startAt, rental.endAt);
  return { extras, days, currency, initial: initialPriceEdit(storedRentalPrice(toPriceEditRental(rental)), extras, days) };
}

export type PreparedPriceEdit =
  | { error: string; field: string }
  | { unchanged: true }
  | {
      data: { pricing: Prisma.InputJsonValue; priceEditedAt: Date };
      log: { previousTotal: number | null; newTotal: number; summary: string; currency: Currency };
    };

/**
 * Lee «Editar precio y extras» del formulario (`rentAmount`, `otherAmount`,
 * `extras`) y arma el contrato nuevo. `days` = días con las fechas que quedan
 * (el formulario de autos de terceros las cambia en el mismo envío). Los
 * valores iniciales se recalculan acá igual que en la página, con las fechas
 * de antes: así se sabe qué tocó el empleado.
 */
export async function preparePriceEdit(
  rental: PriceEditSource,
  formData: FormData,
  days: number,
): Promise<PreparedPriceEdit> {
  const rent = parseAmount(String(formData.get("rentAmount") ?? "").trim() || "0");
  if (rent == null || rent < 0) return { error: "Revisá el precio del alquiler.", field: "rentAmount" };
  const other = parseSignedAmount(String(formData.get("otherAmount") ?? ""), parseAmount);
  if (other == null) return { error: "Revisá «Traslado y otros».", field: "otherAmount" };

  const [catalog, conditions] = await Promise.all([
    getWebExtras(),
    prisma.conditionSettings.findUnique({
      where: { id: 1 },
      select: { deductible: true, deductibleReduced: true, deductibleTruck: true, deductibleReducedTruck: true },
    }),
  ]);
  const { extras, initial, currency } = priceEditFormData(rental, catalog);
  const choices = parseExtraChoices(formData.get("extras"));
  const resolved = resolveExtras(choices, extras, days, dayRentFor(rent, days));
  // Descuento acordado (v248): sobre alquiler + traslado y otros + extras.
  const discountInput = discountInputFromForm(formData, parseAmount);
  if (discountInput === "invalid") return { error: "Revisá el descuento.", field: "discountValue" };
  const discount = agreedDiscountFor(Math.max(0, rent + other + resolved.total), discountInput);
  const total = Math.round((rent + other + resolved.total - (discount?.amount ?? 0)) * 100) / 100;

  const oldDays = quoteBillableDays(rental.startAt, rental.endAt);
  // Con tolerancia de $1: el alquiler guardado es precio por día × días, con centavos de redondeo.
  const rentChanged = Math.abs(rent - initial.rent) >= 1 || days !== oldDays;
  const extrasChanged =
    !sameChoices(choices, initial.choices) ||
    Math.abs(resolved.total - extrasAmount(initial.choices, extras, oldDays, dayRentFor(initial.rent, oldDays))) >= 0.01;
  const otherChanged = Math.abs(other - initial.other) >= 1;
  const totalChanged = initial.total == null || Math.abs(total - initial.total) >= 0.01;
  const discountChanged = !sameDiscount(discount, initial.discount);
  if (!rentChanged && !extrasChanged && !otherChanged && !totalChanged && !discountChanged) return { unchanged: true };
  if (initial.total == null && total <= 0) return { unchanged: true };

  const d = deductiblesFor(rental.vehicle?.isTruck ?? false, deductibleConditions(conditions));
  const pricing = planContractPriceEdit((rental.pricing ?? {}) as ContractPricing, {
    rent,
    other,
    days,
    extras: resolved,
    discount,
    rentChanged,
    extrasChanged,
    deductibles:
      d.deductible != null && d.deductibleReduced != null
        ? { deductible: d.deductible, deductibleReduced: d.deductibleReduced }
        : null,
    booking: { accessoriesAmount: num(rental.bookingAccessoriesAmount), kmPacks: rental.bookingKmPacks },
  });

  return {
    data: { pricing: pricing as Prisma.InputJsonValue, priceEditedAt: new Date() },
    log: {
      previousTotal: initial.total,
      newTotal: pricing.total!,
      currency,
      summary: priceEditSummary({
        rentBefore: initial.rent,
        rentAfter: rent,
        extrasBefore: choiceLabels(initial.choices, extras),
        extrasAfter: choiceLabels(choices, extras),
        otherBefore: initial.other,
        otherAfter: other,
        discountBefore: initial.discount,
        discountAfter: discount,
        format: (n) => formatMoney(n, currency),
      }),
    },
  };
}

/** Guarda lo preparado: contrato, historial y desverifica. Dentro de la transacción del llamador. */
export async function savePriceEdit(
  tx: Prisma.TransactionClient,
  rental: Pick<Rental, "id" | "status">,
  prepared: Extract<PreparedPriceEdit, { data: unknown }>,
  user: { id: string; name: string },
): Promise<void> {
  await tx.rental.update({ where: { id: rental.id }, data: prepared.data });
  await tx.rentalPriceEdit.create({
    data: {
      rentalId: rental.id,
      previousTotal: prepared.log.previousTotal,
      newTotal: prepared.log.newTotal,
      previousCurrency: prepared.log.currency,
      currency: prepared.log.currency,
      summary: prepared.log.summary,
      afterHandover: rental.status === "active",
      createdById: user.id,
      createdByName: user.name,
    },
  });
  await autoUnverifyRental(tx, rental.id, "Se editó el precio o los extras.");
}
