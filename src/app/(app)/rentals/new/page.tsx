import type { Metadata } from "next";
import { quoteDiscountInput } from "@/lib/agreed-discount";
import { prisma } from "@/lib/prisma";
import { currentDayRate } from "@/lib/day-rate";
import { getDayRates } from "@/lib/day-rate-server";
import { requireUser } from "@/lib/auth-helpers";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { getChatPrefill } from "@/lib/whatsapp/chat-prefill";
import { inquiryNote } from "@/lib/whatsapp/classification-parse";
import { RentalForm, type RentalFormInitial } from "../rental-form";
import { createRental } from "../actions/create";
import { getBookingPlaceOptions } from "@/lib/booking-options";
import { getRentalPriceCatalog } from "@/lib/rental-price-catalog";
import { formatDateTimeInput } from "@/lib/datetime";
import { quoteBillableDays } from "@/lib/quote-estimate";
import { longRentalTierFor } from "@/lib/long-rental-discount";
import { parseQuoteExtras, quoteExtraChoices } from "@/lib/quote-extras";
import type { DiscountInput } from "@/lib/agreed-discount";
import { wallTimeParam } from "@/lib/new-rental-link";
import { formatDate } from "@/lib/datetime";
import { quoteExtrasTotal } from "@/lib/quote-extras";
import { quotePriceOptions } from "@/lib/quote-price-options";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";
import { usdQuoteTeamNote, usdQuoteToArs } from "@/lib/usd-pricing/quote";

export const metadata: Metadata = { title: "Nuevo alquiler — Andes" };

/** Horario que se precarga cuando el cliente no dijo la hora. */
const DEFAULT_TIME = "09:00";

export default async function NewRentalPage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string; vehicle?: string; from?: string; to?: string; quote?: string }>;
}) {
  await requireUser();
  const params = await searchParams;
  // «Pasar a reserva» (v230): el presupuesto trae auto, fechas, lugares,
  // precio, cliente y chat. Uno ya reservado o un link del bot no se usa.
  const quote = params.quote
    ? await prisma.rentalQuote.findFirst({
        where: { id: params.quote, bookedRentalId: null, bookingToken: null },
      })
    : null;
  const chat = quote ? (quote.conversationId ?? undefined) : params.chat;

  const [vehicles, placeOptions, prefill, priceCatalog, dayRates] = await Promise.all([
    prisma.vehicle.findMany({
      where: { archivedAt: null },
      orderBy: [{ brand: "asc" }, { model: "asc" }],
      select: {
        id: true,
        plate: true,
        name: true,
        brand: true,
        model: true,
        ownership: true,
        wpCarId: true,
        dailyRate: true,
        isTruck: true,
      },
    }),
    getBookingPlaceOptions(),
    getChatPrefill(chat),
    getRentalPriceCatalog(),
    getDayRates(),
  ]);
  const knownVehicle = (id: string | null | undefined) => (id && vehicles.some((v) => v.id === id) ? id : "");
  const asked = prefill?.inquiry;
  const contact = prefill
    ? { clientName: prefill.name ?? "", clientEmail: prefill.email ?? "", clientPhone: prefill.phone }
    : {};

  let initial: RentalFormInitial | undefined;
  if (quote) {
    const days = quoteBillableDays(quote.startAt, quote.endAt);
    // El presupuesto guarda el alquiler a precio de lista; el alta, con el
    // descuento por alquiler largo ya aplicado (como la web).
    const long = longRentalTierFor(days, priceCatalog.longRentalTiers);
    let listRent = quote.estimatedTotal != null ? Number(quote.estimatedTotal) : null;
    let deliveryFee = quote.deliveryFee != null ? Number(quote.deliveryFee) : null;
    let discount: DiscountInput | null = quoteDiscountInput(quote.discountPercent, quote.discountAmount);
    let teamNote = quote.note ?? "";
    let extraNote: string | undefined;
    // Presupuesto en dólares (v275): la reserva va en pesos, con el dólar de
    // precios de hoy; lo acordado en dólares queda en la nota del equipo. Los
    // extras se recalculan en pesos en el alta (van como elección, no importe).
    if (quote.currency === "usd") {
      const rate = (await getPricingFx()).rate;
      const extras = parseQuoteExtras(quote.extras);
      const totalUsd =
        listRent != null && listRent > 0
          ? (quotePriceOptions(
              listRent,
              days,
              [],
              (deliveryFee ?? 0) + quoteExtrasTotal(extras),
              priceCatalog.longRentalTiers,
              discount,
              "usd",
            )[0]?.total ?? null)
          : null;
      const note = usdQuoteTeamNote(totalUsd, rate, formatDate(new Date()));
      teamNote = teamNote ? `${note}\n\n${teamNote}` : note;
      extraNote = `${note} Revisá los montos antes de guardar.`;
      if (rate != null) {
        const ars = usdQuoteToArs(
          { listRent, deliveryFee, discountAmount: discount?.mode === "amount" ? discount.value : null },
          rate,
        );
        listRent = ars.listRent;
        deliveryFee = ars.deliveryFee;
        if (discount?.mode === "amount" && ars.discountAmount != null) {
          discount = { ...discount, value: ars.discountAmount };
        }
      } else {
        listRent = null;
        deliveryFee = null;
        if (discount?.mode === "amount") discount = null;
      }
    }
    initial = {
      source: "quote",
      conversationId: quote.conversationId,
      quoteId: quote.id,
      values: {
        ...contact,
        clientName: quote.clientName?.trim() || prefill?.name || "",
        vehicleId: knownVehicle(quote.vehicleId),
        startAt: formatDateTimeInput(quote.startAt),
        endAt: formatDateTimeInput(quote.endAt),
        pickupPlace: quote.pickupPlaceName ?? "",
        returnPlace: quote.returnPlaceName ?? "",
        teamNote,
      },
      timesAssumed: false,
      price: {
        rent: listRent != null ? Math.round(listRent * (1 - (long?.percent ?? 0) / 100)) : null,
        deliveryFee,
        extras: quoteExtraChoices(parseQuoteExtras(quote.extras)),
        discount,
      },
      extraNote,
    };
  } else if (prefill && asked) {
    initial = {
      source: "chat",
      conversationId: prefill.conversationId,
      values: {
        ...contact,
        vehicleId: knownVehicle(params.vehicle),
        startAt: asked.startDate ? `${asked.startDate}T${asked.pickupTime ?? DEFAULT_TIME}` : "",
        endAt: asked.endDate ? `${asked.endDate}T${asked.returnTime ?? asked.pickupTime ?? DEFAULT_TIME}` : "",
        pickupPlace: asked.pickupPlace ?? "",
        returnPlace: asked.returnPlace ?? asked.pickupPlace ?? "",
        teamNote: inquiryNote(asked) ?? "",
      },
      timesAssumed: Boolean(asked.startDate && (!asked.pickupTime || !asked.returnTime)),
    };
  }
  // «Crear la reserva con estos días» desde el Calendario (v230): auto y
  // fechas del rango marcado (con un chat vinculado, además sus datos).
  const from = wallTimeParam(params.from);
  const to = wallTimeParam(params.to);
  if (!quote && from && to) {
    initial = {
      source: initial ? "chat" : "calendar",
      conversationId: initial?.conversationId ?? null,
      values: { ...initial?.values, vehicleId: knownVehicle(params.vehicle), startAt: from, endAt: to },
      timesAssumed: false,
    };
  }

  const options = vehicles.map((v) => ({
    id: v.id,
    label: vehicleLabelWithPlate(v) + (v.ownership === "third_party" ? " (Tercero)" : ""),
    thirdParty: v.ownership === "third_party",
    wpCarId: v.wpCarId,
    dailyRate: currentDayRate(v, dayRates, new Date(priceCatalog.now)),
    isTruck: v.isTruck,
  }));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <h1 className="text-2xl font-bold tracking-tight">Nuevo alquiler manual</h1>
      <RentalForm action={createRental} vehicles={options} placeOptions={placeOptions} priceCatalog={priceCatalog} initial={initial} />
    </div>
  );
}
