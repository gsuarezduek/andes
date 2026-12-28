import { agreedDiscountLabel, readAgreedDiscount } from "@/lib/agreed-discount";
import { activeOwnerContractWhere } from "@/lib/owner-contract-server";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { formatDateTime, formatDateInput, formatDateTimeInput } from "@/lib/datetime";
import { KM_PACK_MAX, deductibleConditions, deductiblesFor, kmPackPriceFor, type ContractPricing, type RentalPayment } from "@/lib/contract";
import { InspectionWizard } from "@/components/inspection/inspection-wizard";
import { getCurrentContract } from "@/lib/contract-version";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { saveHandover } from "./actions";
import { createRemoteSignature } from "../remote-sign-actions";
import { getCurrentUsdRate } from "@/lib/usd-rate-queries";
import { isUsdPricing, toUsd } from "@/lib/rental-currency";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";

export const metadata: Metadata = { title: "Entrega — Andes" };

export default async function HandoverPage({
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
      inspections: { where: { type: "handover" }, select: { id: true } },
    },
  });
  if (!rental) notFound();
  if (rental.status !== "reserved" || rental.inspections.length > 0) {
    // Ya entregado, activo, finalizado o cancelado: no se puede iniciar entrega.
    redirect(`/rentals/${rental.id}`);
  }
  // Reserva en dólares (v278): el contrato se carga en dólares. Lo que no
  // está en el contrato y viene de la orden o de Condiciones (en pesos) se
  // pasa al dólar con que se pasó la reserva.
  const isUsd = isUsdPricing(rental.pricing);
  const usdRate = isUsd ? ((rental.pricing as ContractPricing).usdRate ?? null) : null;
  const pricingFxToday = isUsd ? (await getPricingFx()).rate : null;
  const inCurrency = (v: number | null | undefined, decimals: number) =>
    v != null && usdRate ? toUsd(v, usdRate, decimals) : v;

  const [checklistItems, vehicles, conditions, paymentMethods] = await Promise.all([
    prisma.checklistItem.findMany({
      where: { active: true },
      orderBy: { ordering: "asc" },
      select: { id: true, label: true },
    }),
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
        ownerContracts: { where: activeOwnerContractWhere(), take: 1, select: { id: true } },
      },
    }),
    prisma.conditionSettings.findUnique({ where: { id: 1 } }),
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

  // Condiciones precargadas: lo que ya cargó el empleado (rental.pricing) tiene
  // prioridad; se completa con el precio/días de la reserva (VikRentCar) y con
  // la plantilla global de Configuración. Todo editable en el wizard.
  const saved = (rental.pricing ?? {}) as Record<string, unknown>;
  // Pagos ya cargados antes de la entrega (botón "Agregar pago" del detalle
  // de la reserva): se precargan en "Paga" — ver InspectionWizardProps.
  const initialPayments = (saved.payments as RentalPayment[] | undefined) ?? [];
  const initialPricing: Record<string, string> = {};
  const pesoDeductibles = deductiblesFor(rental.vehicle?.isTruck ?? false, deductibleConditions(conditions));
  const deductibles = {
    deductible: inCurrency(pesoDeductibles.deductible, 0) ?? null,
    deductibleReduced: inCurrency(pesoDeductibles.deductibleReduced, 0) ?? null,
  };
  const preset = (key: string, value: number | null | undefined) => {
    if (saved[key] !== undefined && saved[key] !== null) initialPricing[key] = String(saved[key]);
    else if (value !== undefined && value !== null) initialPricing[key] = String(value);
  };
  preset("dailyRate", inCurrency(rental.bookingPricePerDay ? Number(rental.bookingPricePerDay) : null, 2));
  preset("days", rental.bookingDays);
  // OJO: "Seña" NO se precarga desde bookingPaid (totpaid de VikRentCar) a
  // propósito. Ese monto ya entra solo como cobro de Caja vinculado a la
  // reserva (`importBookingPayment`, corre en el sync) y queda reflejado en
  // `initialPayments`/"Paga" más abajo — precargarlo también acá duplicaba la
  // misma plata en el saldo (`Total − Seña − Paga` restaba dos veces el mismo
  // pago). "Seña" queda libre para un adelanto real que NO haya pasado por
  // Caja (poco común desde que los pagos se unificaron).
  // order_total de VikRentCar = total con extras (incluye accesorios y, si
  // corresponde, el extra por combinación de lugar de retiro/devolución).
  preset("total", inCurrency(rental.bookingTotal ? Number(rental.bookingTotal) : null, 0));
  preset("kmPerDay", conditions?.kmPerDay);
  preset("extraKmRate", inCurrency(conditions?.extraKmRate ? Number(conditions.extraKmRate) : null, 2));
  preset("extraHourPercent", conditions?.extraHourPercent);
  // Packs de km que compró en la reserva (v209): cantidad y lo que pagó por
  // pack, así la devolución le suma esos km. Sin packs, el precio de Condiciones.
  const bookedPacks = rental.bookingKmPacks != null && rental.bookingKmPacks > 0 ? Math.min(rental.bookingKmPacks, KM_PACK_MAX) : null;
  preset("kmPacks", bookedPacks);
  preset(
    "kmPackPrice",
    inCurrency(
      bookedPacks && rental.bookingKmPackPrice != null
        ? Number(rental.bookingKmPackPrice)
        : kmPackPriceFor(rental.vehicle?.isTruck ?? false, {
            kmPackPrice: conditions?.kmPackPrice ? Number(conditions.kmPackPrice) : null,
            kmPackPriceTruck: conditions?.kmPackPriceTruck ? Number(conditions.kmPackPriceTruck) : null,
          }),
      2,
    ),
  );
  // Accesorios (silla de bebé, etc.; los packs de km van aparte) → importe.
  preset("accessoriesAmount", inCurrency(rental.bookingAccessoriesAmount ? Number(rental.bookingAccessoriesAmount) : null, 2));
  // Franquicia: la reducida si la reserva trae mejora de seguro; si no, la
  // estándar — la de camionetas si el auto es camioneta (ver deductiblesFor).
  // La mejora de seguro editada en el contrato antes de la entrega (v229) manda.
  const insuranceUpgrade =
    typeof saved.insuranceUpgrade === "boolean" ? saved.insuranceUpgrade : rental.bookingInsuranceUpgrade;
  preset("deductible", (insuranceUpgrade ? deductibles.deductibleReduced : deductibles.deductible) || null);
  // Precargas de texto/flag (no numéricas): descripción de accesorios y mejora de
  // seguro. Solo si el empleado todavía no las cargó (saved gana).
  if (saved.accessoriesDesc === undefined && rental.bookingAccessories) {
    initialPricing.accessoriesDesc = rental.bookingAccessories;
  }
  if (saved.insuranceUpgrade === undefined && rental.bookingInsuranceUpgrade) {
    initialPricing.insuranceUpgrade = "true";
  }
  // Campos que solo puede haber cargado el empleado (no se precargan).
  // "payments" es un array (líneas de pago), no un escalar: se maneja aparte
  // en `draft.payments`, nunca como string en `pricing`.
  for (const [k, v] of Object.entries(saved)) {
    // La moneda no es un campo del formulario: el wizard la recibe aparte y la entrega la toma de la reserva.
    if (k === "payments" || k === "currency" || k === "usdRate") continue;
    if (initialPricing[k] === undefined && v !== null && v !== undefined) initialPricing[k] = String(v);
  }

  const existingDamages = rental.vehicleId
    ? await prisma.damage.findMany({
        where: { vehicleId: rental.vehicleId, repaired: false, view: "top" },
        select: { posX: true, posY: true, description: true },
      })
    : [];

  const vehicleMissingContract =
    rental.vehicle?.ownership === "third_party" &&
    !vehicles.find((v) => v.id === rental.vehicleId)?.ownerContracts.length;

  const agreedDiscount = readAgreedDiscount(rental.pricing);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5">
      <h1 className="text-2xl font-bold tracking-tight">Entrega</h1>
      {/* Aviso, no bloqueo: una entrega no se traba por un papel pendiente con el titular. */}
      {vehicleMissingContract && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          Este auto de tercero no tiene un contrato de cesión vigente con su titular. Podés entregarlo igual.
        </p>
      )}
      <InspectionWizard
        mode="handover"
        save={saveHandover}
        rentalId={rental.id}
        client={{
          name: rental.clientName,
          email: rental.clientEmail,
          phone: rental.clientPhone,
          dni: rental.clientDocNumber,
          address: rental.clientAddress,
        }}
        licenseExpiry={rental.licenseExpiry ? formatDateInput(rental.licenseExpiry) : undefined}
        pricing={initialPricing}
        initialPayments={initialPayments}
        deductibleBase={deductibles.deductible || undefined}
        deductibleReduced={deductibles.deductibleReduced || undefined}
        usdRate={(await getCurrentUsdRate())?.rate ?? null}
        agreedDiscount={agreedDiscount ? agreedDiscountLabel(agreedDiscount) : null}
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
        bookingNote={rental.bookingNote ?? undefined}
        bookingTotal={
          // Con el precio editado en Andes (v229) la referencia es ese total, no el de la web.
          typeof saved.total === "number" ? saved.total : rental.bookingTotal ? Number(rental.bookingTotal) : undefined
        }
        datesLabel={`${formatDateTime(rental.startAt)} → ${formatDateTime(rental.endAt)}`}
        openedAt={formatDateTimeInput(new Date())}
        pickupContext={{ startAt: rental.startAt, endAt: rental.endAt }}
        vehicle={
          rental.vehicle
            ? {
                id: rental.vehicle.id,
                label: vehicleLabelWithPlate(rental.vehicle) + (rental.vehicle.ownership === "third_party" ? " (Tercero)" : ""),
                currentKm: rental.vehicle.currentKm,
              }
            : null
        }
        maxFuel={rental.vehicle?.fuelLevels}
        vehicleOptions={vehicles.map((v) => ({
          id: v.id,
          label:
            vehicleLabelWithPlate(v) +
            (v.ownership === "third_party"
              ? v.ownerContracts.length > 0
                ? " (Tercero)"
                : " (Tercero, sin contrato de cesión)"
              : ""),
        }))}
        checklistItems={checklistItems}
        existingDamages={existingDamages}
        language={rental.language}
        createRemoteSignature={createRemoteSignature}
        contract={await getCurrentContract()}
      />
    </div>
  );
}
