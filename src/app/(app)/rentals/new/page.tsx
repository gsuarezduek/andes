import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { getChatPrefill } from "@/lib/whatsapp/chat-prefill";
import { inquiryNote } from "@/lib/whatsapp/classification-parse";
import { RentalForm, type RentalFormInitial } from "../rental-form";
import { createRental } from "../actions/create";
import { getBookingPlaceOptions } from "@/lib/booking-options";
import { getRentalPriceCatalog } from "@/lib/rental-price-catalog";

export const metadata: Metadata = { title: "Nuevo alquiler — Andes" };

/** Horario que se precarga cuando el cliente no dijo la hora. */
const DEFAULT_TIME = "09:00";

export default async function NewRentalPage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string; vehicle?: string }>;
}) {
  await requireUser();
  const { chat, vehicle } = await searchParams;

  const [vehicles, placeOptions, prefill, priceCatalog] = await Promise.all([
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
  ]);
  const asked = prefill?.inquiry;
  const initial: RentalFormInitial | undefined =
    prefill && asked
      ? {
          conversationId: prefill.conversationId,
          values: {
            clientName: prefill.name ?? "",
            clientEmail: prefill.email ?? "",
            clientPhone: prefill.phone,
            vehicleId: vehicles.some((v) => v.id === vehicle) ? vehicle! : "",
            startAt: asked.startDate ? `${asked.startDate}T${asked.pickupTime ?? DEFAULT_TIME}` : "",
            endAt: asked.endDate ? `${asked.endDate}T${asked.returnTime ?? asked.pickupTime ?? DEFAULT_TIME}` : "",
            pickupPlace: asked.pickupPlace ?? "",
            returnPlace: asked.returnPlace ?? asked.pickupPlace ?? "",
            teamNote: inquiryNote(asked) ?? "",
          },
          timesAssumed: Boolean(asked.startDate && (!asked.pickupTime || !asked.returnTime)),
        }
      : undefined;

  const options = vehicles.map((v) => ({
    id: v.id,
    label: vehicleLabelWithPlate(v) + (v.ownership === "third_party" ? " (Tercero)" : ""),
    thirdParty: v.ownership === "third_party",
    wpCarId: v.wpCarId,
    dailyRate: v.dailyRate != null ? Number(v.dailyRate) : null,
    isTruck: v.isTruck,
  }));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <h1 className="text-2xl font-bold tracking-tight">Nuevo alquiler manual</h1>
      <RentalForm action={createRental} vehicles={options} placeOptions={placeOptions} priceCatalog={priceCatalog} initial={initial} />
    </div>
  );
}
