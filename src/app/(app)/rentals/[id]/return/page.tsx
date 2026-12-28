import { agreedDiscountLabel, readAgreedDiscount } from "@/lib/agreed-discount";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { formatDateTime } from "@/lib/datetime";
import { InspectionWizard } from "@/components/inspection/inspection-wizard";
import { getCurrentContract } from "@/lib/contract-version";
import type { ContractPricing } from "@/lib/contract";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { saveReturn } from "./actions";
import { createRemoteSignature } from "../remote-sign-actions";
import { getCurrentUsdRate } from "@/lib/usd-rate-queries";
import { computeRentalPayments } from "@/lib/rental-payments";
import { withExtensionDays } from "@/lib/settlement";
import { KM_CORRECTION_SELECT, effectiveKm } from "@/lib/inspection-km";
import { isUsdPricing } from "@/lib/rental-currency";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";

export const metadata: Metadata = { title: "Devolución — Andes" };

export default async function ReturnPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);

  const rental = await prisma.rental.findUnique({
    where: { id },
    include: {
      vehicle: true,
      inspections: { orderBy: { createdAt: "asc" }, include: { kmCorrections: KM_CORRECTION_SELECT } },
      extensions: { select: { extraDays: true } },
    },
  });
  if (!rental) notFound();

  const handover = rental.inspections.find((i) => i.type === "handover");
  const hasReturn = rental.inspections.some((i) => i.type === "return_");

  // Solo se puede devolver un alquiler activo, con entrega y sin devolución.
  if (rental.status !== "active" || !handover || hasReturn || !rental.vehicle) {
    redirect(`/rentals/${rental.id}`);
  }
  // Reserva en dólares (v279): la liquidación sale en US$ y los pagos nuevos
  // en pesos valen lo que valen al dólar de precios de hoy.
  const isUsd = isUsdPricing(rental.pricing);
  const pricingFxToday = isUsd ? (await getPricingFx()).rate : null;

  const [checklistItems, existingDamages, paymentMethods] = await Promise.all([
    prisma.checklistItem.findMany({
      where: { active: true },
      orderBy: { ordering: "asc" },
      select: { id: true, label: true },
    }),
    prisma.damage.findMany({
      where: { vehicleId: rental.vehicle.id, repaired: false, view: "top" },
      select: { posX: true, posY: true, description: true },
    }),
    prisma.paymentMethod.findMany({
      // Una cuenta Bitcoin no recibe ingresos ni egresos (solo traspasos en BTC).
      where: { active: true, isBitcoin: false, ...(canSeeFinanceOnly ? {} : { financeOnly: false }) },
      orderBy: { ordering: "asc" },
      select: {
        id: true,
        name: true,
        adjustmentPercent: true,
        optionalDiscountPercent: true,
        reference: true,
        requiresNote: true,
        parentId: true,
      },
    }),
  ]);

  const agreedDiscount = readAgreedDiscount(rental.pricing);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5">
      <h1 className="text-2xl font-bold tracking-tight">Devolución</h1>
      <InspectionWizard
        mode="return"
        save={saveReturn}
        rentalId={rental.id}
        client={{
          name: rental.clientName,
          email: rental.clientEmail,
          phone: rental.clientPhone,
          dni: rental.clientDocNumber,
          address: rental.clientAddress,
        }}
        datesLabel={`${formatDateTime(rental.startAt)} → ${formatDateTime(rental.endAt)}`}
        vehicle={{
          id: rental.vehicle.id,
          label: vehicleLabelWithPlate(rental.vehicle),
          currentKm: rental.vehicle.currentKm,
        }}
        vehicleOptions={[]}
        checklistItems={checklistItems}
        existingDamages={existingDamages}
        maxFuel={rental.vehicle.fuelLevels}
        language={rental.language}
        usdRate={(await getCurrentUsdRate())?.rate ?? null}
        agreedDiscount={agreedDiscount ? agreedDiscountLabel(agreedDiscount) : null}
        contractBalance={computeRentalPayments(rental).balance}
        currency={isUsd ? "usd" : "ars"}
        pricingFxRate={pricingFxToday}
        paymentMethods={paymentMethods.map((m) => ({
          id: m.id,
          name: m.name,
          adjustmentPercent: m.adjustmentPercent ? Number(m.adjustmentPercent) : undefined,
          optionalDiscountPercent: m.optionalDiscountPercent ? Number(m.optionalDiscountPercent) : undefined,
          reference: m.reference ?? undefined,
          requiresNote: m.requiresNote,
          parentId: m.parentId,
        }))}
        createRemoteSignature={createRemoteSignature}
        contract={await getCurrentContract()}
        returnContext={{
          handoverKm: effectiveKm(handover), // corregido por un admin si lo hay (v259)
          handoverFuel: handover.fuelLevel,
          // Devolución pactada: contra esto se mide el atraso. Si el cliente
          // avisó y se extendió antes (`extendRental`), `endAt` ya se movió y
          // no hay atraso que cobrar.
          endAt: rental.endAt,
          // Con los días de las extensiones (v245): suman km incluidos.
          pricing: withExtensionDays(rental.pricing as ContractPricing | null, rental.extensions) ?? undefined,
        }}
      />
    </div>
  );
}
