import type { Metadata } from "next";
import { agreedDiscountLabel, readAgreedDiscount } from "@/lib/agreed-discount";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import { currentDayRate } from "@/lib/day-rate";
import { getDayRates } from "@/lib/day-rate-server";
import { OPERATOR_FILTER } from "@/lib/users";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { SectionTitle } from "@/components/ui/section-title";
import { rentalOriginLabels } from "@/lib/labels";
import { rentalStatusDisplay } from "@/lib/rental-ui";
import { KM_PACK_SIZE, formatMoney, type ContractPricing } from "@/lib/contract";
import { env } from "@/lib/env";
import { vikrentcarOrderUrl } from "@/lib/vikrentcar";
import { ExternalLinkIcon } from "@/components/ui/icons";
import { StatusBanners } from "@/components/rentals/status-banners";
import { RentalDetailTabs } from "@/components/rentals/rental-detail-tabs";
import { FinesSummary } from "@/components/fines/fines-summary";
import { TeamNotesSection } from "@/components/team-notes-section";
import { BalanceWriteOff } from "@/components/rentals/balance-write-off";
import { CashDiscountFix, type CashDiscountAppliedLine, type CashDiscountFixOffer } from "@/components/rentals/cash-discount-fix";
import { RentalVerificationSection } from "@/components/rentals/rental-verification-section";
import { canVerifyRental, isRentalVerified } from "@/lib/rental-verification";
import { addRentalNote, resolveRentalNote } from "./notes-actions";
import { ClientInfoSection } from "@/components/rentals/client-info-section";
import { DateInfoSection } from "@/components/rentals/date-info-section";
import { PaymentsSection } from "@/components/rentals/payments-section";
import { PaymentHistorySection } from "@/components/rentals/payment-history-section";
import { RentalMoneyButton, type CurrencyChangePreview } from "@/components/rentals/rental-money-button";
import { ExtendRentalButton } from "@/components/rentals/extend-rental-button";
import { RentalExtensionsSection } from "@/components/rentals/rental-extensions-section";
import { PendingExtensionBanner } from "@/components/rentals/pending-extension-banner";
import { PendingTotalChangeBanner } from "@/components/rentals/pending-total-change-banner";
import { RentalTotalChangesSection } from "@/components/rentals/rental-total-changes-section";
import { RentalVehicleChangesSection } from "@/components/rentals/rental-vehicle-changes-section";
import { AddServiceButton } from "@/components/rentals/add-service-button";
import { ScheduleEditSection } from "@/components/rentals/schedule-edit-section";
import { DocumentsSection } from "@/components/rentals/documents-section";
import { InspectionsSection } from "@/components/rentals/inspections-section";
import { DangerZoneSection } from "@/components/rentals/danger-zone-section";
import { CancelReservationSection } from "@/components/rentals/cancel-reservation-section";
import { MergeDuplicateSection } from "@/components/rentals/merge-duplicate-section";
import { RentalWebEditSection, RentalWebHoldSection } from "@/components/rentals/rental-web-hold-section";
import { webHoldVisibility } from "@/lib/rental-web-hold/core";
import { BookingNoteSection } from "@/components/rentals/booking-note-section";
import { BookingReceiptsSection } from "@/components/rentals/booking-receipts-section";
import { parseBookingReceipts } from "@/lib/booking-receipts";
import { ConfirmationMenu } from "@/components/rentals/confirmation-menu";
import { formatDateTime } from "@/lib/datetime";
import { getRentalDetail, getEditableVehicles, getMergeCandidates } from "@/lib/rental-detail-queries";
import { computeRentalFlags, isManualThirdPartyRental } from "@/lib/rental-flags";
import { getBookingPaymentMethodOptions, getBookingPlaceOptions } from "@/lib/booking-options";
import { computeRentalPayments, paymentAccent } from "@/lib/rental-payments";
import { agreedGuarantee, guaranteeStage, rentalGuaranteeViews } from "@/lib/rental-payment-groups";
import { getCashDiscountAccount } from "@/lib/payment-discounts-server";
import { cashDiscountUsdOption, planCashDiscountFix } from "@/lib/cash-discount-fix";
import { getCurrentUsdRate } from "@/lib/usd-rate-queries";
import { getConversationForRental, isSessionWindowOpen } from "@/lib/whatsapp/conversations";
import { getQuickReplySetup, NO_QUICK_REPLIES } from "@/lib/whatsapp/quick-replies";
import { ConversationThread } from "@/components/whatsapp/conversation-thread";
import { SendUsdInfoButton } from "@/components/whatsapp/send-usd-info-button";
import { suggestedConfirmationLocale } from "@/lib/booking-confirmation/dictionary";
import { AutoRefresh } from "@/components/auto-refresh";
import { getBuildId } from "@/lib/build-id";
import { getMaintenanceCostOptions } from "@/lib/maintenance-debt";
import { getRentalPriceCatalog } from "@/lib/rental-price-catalog";
import { estimateRent } from "@/lib/rental-price";
import { canEditRentalPrice, priceEditFormData } from "@/lib/rental-price-edit-server";
import { USD_RENTAL_ACTIVE_NOTICE, USD_RENTAL_NOTICE } from "@/lib/rental-currency";
import { planRentalCurrencyChange, usdListRent } from "@/lib/rental-currency-server";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";
import { adjustmentsIn } from "@/lib/usd-pricing/quote";
import { RentalPriceEditsSection } from "@/components/rentals/rental-price-edits-section";
import { getReturnConflicts } from "@/lib/rental-return-conflicts";

export const metadata: Metadata = { title: "Alquiler — Andes" };

/** Placeholder para una pestaña sin contenido — sin esto, la pestaña queda
 *  en blanco y parece rota en vez de simplemente "no hay nada acá todavía". */
function TabEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
      {children}
    </p>
  );
}

function canAddPaymentStatus(status: string): boolean {
  return status === "reserved" || status === "active" || status === "finished";
}

export default async function RentalDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ entrega?: string; devolucion?: string; fusion?: string; service?: string }>;
}) {
  const { id } = await params;
  const { entrega, devolucion, fusion, service } = await searchParams;
  const user = await requireUser();
  const isAdmin = hasAdminAccess(user.role);

  const rental = await getRentalDetail(id);
  if (!rental) notFound();
  const [returnConflict] = await getReturnConflicts({ rentalId: rental.id });

  const activeNotes = rental.teamNotes.filter((n) => !n.resolvedAt);
  const resolvedNotes = rental.teamNotes.filter((n) => n.resolvedAt);

  // Para mencionar (@) a un compañero en una nota de equipo — ver TeamNotesSection.
  const teamMembers = await prisma.user.findMany({
    where: OPERATOR_FILTER,
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  const {
    canStartHandover,
    canStartReturn,
    canStartHandoverNow,
    canMarkService,
    canCloseService,
    canEditPickup,
    canEditReturn,
    canExtendRental,
  } = computeRentalFlags(rental);

  // Alquiler manual de un auto de tercero: no pasa por VikRentCar, así que
  // "Datos de pago y retiro" se edita acá (lugares de la lista de la web,
  // método de pago, idioma) en vez de solo hora/lugar en Inspecciones.
  const thirdPartyManual = isManualThirdPartyRental(rental);
  const bookingInfoOptions =
    thirdPartyManual && canEditReturn
      ? await Promise.all([getBookingPlaceOptions(), getBookingPaymentMethodOptions()]).then(
          ([placeOptions, paymentOptions]) => ({ placeOptions, paymentOptions }),
        )
      : undefined;

  // «Editar precio y extras» (v229): confirmada o entregada, de cualquier origen.
  const priceEdit = canEditRentalPrice(rental.status)
    ? await getRentalPriceCatalog().then(async (catalog) => {
        const form = priceEditFormData(rental, catalog.extras);
        // Reserva en dólares (v277): «Usar» propone el alquiler con los precios
        // en USD de Tarifas, y un descuento fijo por medio de pago va en dólares.
        if (form.currency === "usd") {
          const rate = (rental.pricing as ContractPricing | null)?.usdRate ?? null;
          return {
            ...form,
            catalog: { adjustments: adjustmentsIn(catalog.adjustments, "usd", rate), cashDiscounts: catalog.cashDiscounts },
            webRent: await usdListRent(rental, catalog.extraHourPercent),
          };
        }
        const v = rental.vehicle;
        // Auto propio: la tarifa de la web; de tercero, la cargada en la ficha
        // (sin temporadas, v272). La cuenta es la misma.
        const web =
          v
            ? estimateRent({
                dailyRate: currentDayRate(v, await getDayRates(), new Date(catalog.now)),
                wpCarId: v.wpCarId,
                seasonRows: catalog.seasonRows,
                startAt: rental.startAt,
                endAt: rental.endAt,
                now: new Date(catalog.now),
                extraHourPercent: catalog.extraHourPercent,
                longRentalTiers: catalog.longRentalTiers,
              })
            : null;
        return {
          ...form,
          catalog: { adjustments: catalog.adjustments, cashDiscounts: catalog.cashDiscounts },
          webRent: web?.rent ?? null,
        };
      })
    : null;

  // Antes de la entrega se pueden editar contacto y vehículo aquí mismo.
  const editableVehicles = canStartHandover ? await getEditableVehicles() : [];

  // "¿Es un duplicado?": reserva importada de VikRentCar (tiene wpBookingId),
  // todavía sin entregar y sin inspección → candidata a ser la orden que se
  // cargó solo para bloquear el auto, mientras el alquiler real ya se
  // entregó con otra carga en Andes. Solo admin.
  const canMergeDuplicate =
    isAdmin && rental.status === "reserved" && rental.wpBookingId != null && rental.inspections.length === 0;
  const mergeCandidates = canMergeDuplicate ? await getMergeCandidates(rental.id) : [];

  // Reserva manual en la web (v201): si su auto está ocupado en VikRentCar.
  const webHoldView = webHoldVisibility(rental, rental.webHold != null);

  const payments = computeRentalPayments(rental);
  const { hasContract, hasRealPaid, totalRef, paidSoFar, balance, writeOff, showPayments, currency } = payments;
  const isUsd = currency === "usd";
  // Reserva en dólares (v277): el saldo en pesos al dólar de precios de hoy, de referencia.
  const pricingFxToday = isUsd || rental.status === "reserved" ? (await getPricingFx()).rate : null;
  const balanceArsToday = isUsd && balance != null && pricingFxToday ? Math.round(balance * pricingFxToday) : null;
  const accent = paymentAccent(rental.status, rental.bookingConfirmed, payments);
  const agreedDiscount = readAgreedDiscount(rental.pricing);
  const agreedDiscountText = agreedDiscount ? agreedDiscountLabel(agreedDiscount) : null;

  // Descuento en efectivo que no se marcó al cargar el pago (v200): el admin
  // lo aplica después. Lo ya aplicado lo ven todos.
  const paymentLines = (rental.pricing as ContractPricing | null)?.payments ?? [];

  // Pagos del alquiler y garantía por separado (v281): cada movimiento de Caja
  // con lo que hace falta para saber dónde entró la garantía y si se devolvió.
  const movementRows = rental.cashMovements.map((m) => ({
    id: m.id,
    type: m.type,
    isGuarantee: m.isGuarantee,
    guaranteeSourceId: m.guaranteeSourceId,
    guaranteeResolvedAt: m.guaranteeResolvedAt,
    guaranteeReturnedAmount: m.guaranteeReturnedAmount != null ? Number(m.guaranteeReturnedAmount) : null,
    guaranteeChargedAmount: m.guaranteeChargedAmount != null ? Number(m.guaranteeChargedAmount) : null,
    description: m.description,
    amount: Number(m.amount),
    currency: m.currency,
    paymentMethodName: m.paymentMethodName,
    paymentMethodNote: m.paymentMethodNote,
    needsConfirmation: m.needsConfirmation,
    createdByName: m.createdByName ?? null,
    createdAt: m.createdAt,
    invoiceEligible: m.type === "income" && !m.isGuarantee && m.guaranteeSourceId == null,
    needsInvoice: m.needsInvoice,
    invoicedAt: m.invoicedAt,
    invoicingName: m.invoicingName,
    invoicingCuit: m.invoicingCuit,
    accountAutoInvoice: m.paymentMethod?.ownership === "own" && !!m.paymentMethod.autoInvoice,
  }));
  const guaranteeViews = rentalGuaranteeViews(movementRows);
  const agreed = agreedGuarantee(
    rental.pricing as ContractPricing | null,
    rental.status === "active" || rental.status === "finished",
    movementRows.some((m) => guaranteeStage(m) != null),
  );
  const cashDiscountApplied: CashDiscountAppliedLine[] = paymentLines.flatMap((p, index) =>
    p.discountAppliedLater
      ? [
          {
            index,
            methodName: p.methodName,
            percent: p.discountPercent ?? 0,
            charged: p.adjustedAmount,
            amount: p.amount,
            usdValue: isUsd ? p.usdValue : undefined,
            byName: p.discountAppliedLater.byName,
            at: p.discountAppliedLater.at,
          },
        ]
      : [],
  );
  let cashDiscountOffer: CashDiscountFixOffer | null = null;
  if (isAdmin && canAddPaymentStatus(rental.status) && !writeOff && balance != null && balance > 0) {
    const account = await getCashDiscountAccount();
    // En dólares (v279), el saldo se compara en pesos al dólar del día de cada pago.
    const usdOption = cashDiscountUsdOption((rental.pricing ?? {}) as ContractPricing);
    const res = account ? planCashDiscountFix(paymentLines, balance, account, usdOption) : null;
    if (account && res && "plan" in res && res.plan.closesBalance) {
      cashDiscountOffer = {
        accountName: account.name,
        percent: account.percent,
        charged: res.plan.charged,
        nextAmount: res.plan.nextAmount,
        balanceBefore: res.plan.balanceBefore,
        balanceAfter: res.plan.balanceAfter,
        currency,
        nextUsdValue: res.plan.nextUsdValue,
      };
    }
  }

  // Extensiones: las detectadas por el sync (VikRentCar primero) quedan con
  // `amount` null hasta que alguien carga el cobro (ver PendingExtensionBanner).
  const pendingExtensions = rental.extensions.filter((e) => e.amount == null);
  const resolvedExtensions = rental.extensions
    .filter((e) => e.amount != null)
    .map((e) => ({ ...e, amount: Number(e.amount) }));

  // Cambios de total en VikRentCar con el contrato ya cargado (ver RentalTotalChange).
  const totalChanges = rental.totalChanges.map((c) => ({
    id: c.id,
    status: c.status,
    previousTotal: Number(c.previousTotal),
    newTotal: Number(c.newTotal),
    appliedAmount: c.appliedAmount != null ? Number(c.appliedAmount) : null,
    resolvedByName: c.resolvedByName,
    resolvedAt: c.resolvedAt,
  }));

  // Extras: los del contrato si tiene total (la entrega o «Editar precio y
  // extras», v229); si no, los de la reserva.
  const contract = (rental.pricing ?? {}) as ContractPricing;
  const fromContract = contract.total != null;
  const shownPacks = (fromContract ? contract.kmPacks : undefined) ?? rental.bookingKmPacks ?? 0;
  const shownAccessories =
    fromContract && contract.accessoriesDesc !== undefined ? contract.accessoriesDesc || null : rental.bookingAccessories;
  const shownInsurance = (fromContract ? contract.insuranceUpgrade : undefined) ?? rental.bookingInsuranceUpgrade;
  const extrasSummary =
    [
      shownPacks > 0
        ? `${shownPacks} ${shownPacks === 1 ? "pack" : "packs"} de KM (+${(shownPacks * KM_PACK_SIZE).toLocaleString("es-AR")} km)`
        : null,
      shownAccessories,
      shownInsurance ? "Mejora de seguro" : null,
    ]
      .filter(Boolean)
      .join(", ") || null;

  // Link directo a la orden en el admin de VikRentCar, si hay un sitio de
  // WordPress configurado: la orden de la web (wpBookingId) o, en una reserva
  // manual publicada en la web (v201), la orden que la ocupa (null si se liberó).
  const wpOrderId = rental.wpBookingId ?? rental.webHold?.wpOrderId ?? null;
  const wpOrderUrl = wpOrderId != null && env.wpSiteUrl ? vikrentcarOrderUrl(env.wpSiteUrl, wpOrderId) : null;

  // Pago suelto (botón del header): solo tiene sentido antes de cerrar la reserva.
  const canAddPayment = rental.status === "reserved" || rental.status === "active" || rental.status === "finished";
  const usdRate = canAddPayment ? ((await getCurrentUsdRate())?.rate ?? null) : null;

  // «Moneda» (v277): pasar a dólares o volver a pesos, solo antes de la entrega.
  let currencyChangePreview: CurrencyChangePreview | null = null;
  if (rental.status === "reserved") {
    const to = isUsd ? "ars" : "usd";
    const plan = await planRentalCurrencyChange(rental, to);
    currencyChangePreview =
      "error" in plan
        ? { error: plan.error }
        : {
            to,
            rate: plan.rate!,
            previousTotal: plan.previousTotal,
            newTotal: plan.newTotal,
            sena: plan.pricing.sena ?? 0,
            paid: plan.pricing.paid ?? 0,
            listRent:
              to === "usd"
                ? await usdListRent(rental, (await getRentalPriceCatalog()).extraHourPercent)
                : null,
          };
  }
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);
  const rawPaymentMethods = await prisma.paymentMethod.findMany({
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
      ownership: true,
      parentId: true,
    },
  });
  const paymentMethods = rawPaymentMethods.map((m) => ({
    id: m.id,
    name: m.name,
    adjustmentPercent: m.adjustmentPercent ? Number(m.adjustmentPercent) : undefined,
    // Solo alquileres de autos ofrecen el descuento opcional (decisión del dueño).
    optionalDiscountPercent: m.optionalDiscountPercent ? Number(m.optionalDiscountPercent) : undefined,
    reference: m.reference ?? undefined,
    requiresNote: m.requiresNote,
    parentId: m.parentId,
  }));
  // Para "volver a poner en servicio": el costo queda como deuda del
  // proveedor/asociado o, si ya se pagó, como egreso de una cuenta propia.
  const serviceCostOptions = rental.status === "out_of_service" ? await getMaintenanceCostOptions(canSeeFinanceOnly) : null;

  // Pestaña "WhatsApp": solo si esta reserva tiene una conversación vinculada
  // (link manual, ver linkRental en /whatsapp/[id]) — la mayoría de las
  // reservas no tiene ninguna.
  const conversation = await getConversationForRental(rental.id);
  const conversationWindowOpen = conversation ? isSessionWindowOpen(conversation.lastInboundAt) : false;
  const conversationTemplates =
    conversation && !conversationWindowOpen
      ? await prisma.whatsAppTemplate.findMany({
          where: { status: "APPROVED" },
          orderBy: { name: "asc" },
          select: { id: true, name: true, language: true, variableCount: true },
        })
      : [];
  const conversationQuickReplies =
    conversation && conversationWindowOpen ? await getQuickReplySetup(conversation.id, user.role) : NO_QUICK_REPLIES;

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <StatusBanners entrega={entrega} devolucion={devolucion} fusion={fusion} service={service} />

      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{rental.clientName}</h1>
          <p className="text-sm text-foreground/60">
            {rentalOriginLabels[rental.origin]}
            {wpOrderId != null ? ` · orden #${wpOrderId}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
        <div className="flex items-center gap-1">
          {canMarkService && (
            <AddServiceButton
              rentalId={rental.id}
              vehicleId={rental.vehicleId!}
              currentKm={rental.vehicle?.currentKm ?? null}
              mode="open"
            />
          )}
          {canCloseService && (
            <AddServiceButton
              rentalId={rental.id}
              vehicleId={rental.vehicleId!}
              currentKm={rental.vehicle?.currentKm ?? null}
              mode="close"
              costOptions={serviceCostOptions ?? undefined}
            />
          )}
          <RentalMoneyButton
            rentalId={rental.id}
            summary={{ currency, balance, balanceArsToday, rateToday: pricingFxToday }}
            payment={
              canAddPayment
                ? {
                    paymentMethods,
                    usdRate,
                    // El descuento opcional se precarga en pesos.
                    pendingBalance: isUsd ? balanceArsToday : balance,
                    agreedDiscount: agreedDiscountText,
                  }
                : null
            }
            price={
              !bookingInfoOptions && priceEdit
                ? { ...priceEdit, isActive: rental.status === "active", fromWeb: rental.wpBookingId != null }
                : null
            }
            correction={
              // Total mal cargado en una reserva finalizada (v295): solo admin.
              isAdmin && rental.status === "finished" && contract.total != null
                ? {
                    total: contract.total,
                    paid: (contract.sena ?? 0) + (contract.paid ?? 0),
                    currency,
                    hasWriteOff: writeOff != null,
                    hasDiscount: agreedDiscount != null,
                  }
                : null
            }
            currencyChange={
              currencyChangePreview
                ? {
                    from: currency,
                    usdRate: payments.usdRate,
                    preview: currencyChangePreview,
                  }
                : null
            }
          />
          {canExtendRental && (
            <ExtendRentalButton
              rentalId={rental.id}
              currentEndAt={rental.endAt}
              // En dólares (v279) la tarifa es la del contrato (US$): la de la orden está en pesos.
              dailyRate={
                (rental.pricing as ContractPricing | null)?.dailyRate ??
                (rental.bookingPricePerDay != null && !isUsd ? Number(rental.bookingPricePerDay) : null)
              }
              currency={currency}
              handoverInspectionId={rental.inspections.find((i) => i.type === "handover")?.id}
              scheduleForm={
                canEditReturn ? (
                  <ScheduleEditSection
                    rental={rental}
                    canEditPickup={canEditPickup}
                    canEditReturn={canEditReturn}
                    bookingInfo={bookingInfoOptions}
                    price={bookingInfoOptions ? (priceEdit ?? undefined) : undefined}
                    embedded
                  />
                ) : undefined
              }
            />
          )}
          {wpOrderUrl && (
            <a
              href={wpOrderUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Ver en VikRentCar"
              aria-label="Ver en VikRentCar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-foreground/60 transition-colors hover:bg-foreground/5 hover:text-foreground"
            >
              <ExternalLinkIcon />
            </a>
          )}
          {(() => {
            const { label, tone } = rentalStatusDisplay(rental.status, rental.bookingConfirmed);
            return (
              <Badge tone={tone} ring={accent}>
                {label}
              </Badge>
            );
          })()}
        </div>
        {/* Comprobante para el cliente (PDF es/pt/en), a mano debajo del estado. */}
        {rental.status !== "out_of_service" && <ConfirmationMenu rentalId={rental.id} language={rental.language} />}
        </div>
      </div>

      {rental.status === "out_of_service" && (
        <p className="rounded-lg bg-blue-500/10 px-4 py-2 text-xs font-medium text-blue-700 dark:text-blue-400">
          Auto en service/arreglo. Usá el ícono de arriba para volver a ponerlo en servicio cuando
          esté listo — sin importar cuánto tarde.
        </p>
      )}

      {isUsd && (rental.status === "reserved" || rental.status === "active") && (
        <p className="rounded-lg bg-sky-500/10 px-4 py-2 text-xs font-medium text-sky-800 dark:text-sky-300">
          {rental.status === "reserved" ? USD_RENTAL_NOTICE : USD_RENTAL_ACTIVE_NOTICE}
        </p>
      )}

      {returnConflict && (
        <p className="rounded-lg bg-red-500/10 px-4 py-2 text-xs font-medium text-red-700 dark:text-red-400">
          El auto todavía no volvió: sigue con{" "}
          <Link href={`/rentals/${returnConflict.late.id}`} className="underline underline-offset-2">
            {returnConflict.late.clientName}
          </Link>
          , que tenía que devolverlo el {formatDateTime(returnConflict.late.endAt)}. Registrá esa devolución, cargá la
          extensión o cambiá el auto de esta reserva.
        </p>
      )}

      {!rental.bookingConfirmed && (
        <p className="rounded-lg bg-orange-500/10 px-4 py-2 text-xs font-medium text-orange-700 dark:text-orange-400">
          Reserva sin confirmar en VikRentCar. Verificá con el cliente antes de entregar.
        </p>
      )}

      <BookingReceiptsSection
        rentalId={rental.id}
        receipts={parseBookingReceipts(rental.bookingReceipts)}
        confirmed={rental.bookingConfirmed}
        wpOrderUrl={wpOrderUrl}
      />

      {rental.bookingConfirmed &&
        rental.status === "reserved" &&
        accent !== "pending" &&
        (paidSoFar == null || paidSoFar === 0) && (
          <p className="rounded-lg bg-red-500/10 px-4 py-2 text-xs font-medium text-red-700 dark:text-red-400">
            Reserva confirmada sin seña registrada en Andes. Cargá el pago con el botón de arriba.
          </p>
        )}

      {accent === "pending" && (
        <p className="rounded-lg bg-red-500/10 px-4 py-2 text-xs font-medium text-red-700 dark:text-red-400">
          Falta pagar {formatMoney(balance, currency)}
          {balanceArsToday != null ? ` (${formatMoney(balanceArsToday, "ars")} con el dólar de precios de hoy)` : ""}.
          {cashDiscountOffer ? (
            ` Si es el ${cashDiscountOffer.percent}% de descuento por pagar en ${cashDiscountOffer.accountName.toLowerCase()}, aplicalo más abajo.`
          ) : rental.status === "finished" &&
            (isAdmin
              ? " Con el botón $ de arriba podés cargar el pago o corregir el total si está mal; si no se va a cobrar, aceptá la pérdida más abajo."
              : " Cargá el pago con el botón $ de arriba.")}
        </p>
      )}

      {/* Extensión detectada por el sync (se cargó primero en VikRentCar):
          la fecha ya llegó sola, falta el cobro. */}
      {pendingExtensions.map((e) => (
        <PendingExtensionBanner key={e.id} extension={e} currency={currency} />
      ))}

      {/* El total cambió en VikRentCar con el contrato ya cargado: falta decidir
          si se suma al contrato. La key remonta el aviso si el total vuelve a cambiar. */}
      {totalChanges
        .filter((c) => c.status === "pending")
        .map((c) => (
          <PendingTotalChangeBanner
            key={`${c.id}-${c.newTotal}`}
            change={c}
            hasExtensions={rental.extensions.length > 0}
          />
        ))}

      {/* Saldo condonado / botón para aceptar la pérdida (solo admin condona). */}
      <BalanceWriteOff
        rentalId={rental.id}
        balance={balance}
        writeOff={writeOff}
        canWriteOff={rental.status === "finished"}
        isAdmin={isAdmin}
        currency={currency}
      />
      <CashDiscountFix rentalId={rental.id} offer={cashDiscountOffer} applied={cashDiscountApplied} isAdmin={isAdmin} />

      {/* Notas del equipo: mensajes internos entre compañeros sobre esta
          reserva. Mientras no se resuelven, alertan en el listado de
          Alquileres y en la barra del Calendario. */}
      <TeamNotesSection
        key={rental.teamNotes.length}
        activeNotes={activeNotes}
        resolvedNotes={resolvedNotes}
        addNote={addRentalNote.bind(null, rental.id)}
        resolveNote={(noteId) => resolveRentalNote.bind(null, rental.id, noteId)}
        placeholder="Ej: el cliente pidió cambiar el horario de entrega… (@ para mencionar a alguien)"
        teamMembers={teamMembers}
        draftKey={`andes:rental-note-draft:${rental.id}`}
        footer={
          /* Verificación de un admin, compacta al pie de las notas: todos ven
             el estado, solo admin la cambia. */
          canVerifyRental(rental.status, rental.bookingConfirmed) ? (
            <RentalVerificationSection
              rentalId={rental.id}
              verified={isRentalVerified(rental) ? { byName: rental.verifiedByName, at: rental.verifiedAt! } : null}
              isAdmin={isAdmin}
              history={isAdmin ? rental.verifications : []}
            />
          ) : undefined
        }
      />

      {/* Info de la reserva (custdata): lo primero, arriba de datos del cliente.
          Editable en cualquier reserva; una vez editada, el sync no la pisa. */}
      <BookingNoteSection
        key={rental.bookingNote ?? ""}
        rentalId={rental.id}
        note={rental.bookingNote}
        fromVikRentCar={rental.origin === "vikrentcar"}
        editedLabel={
          rental.bookingNoteEditedAt
            ? `Editado por ${rental.bookingNoteEditedByName ?? "—"} · ${formatDateTime(rental.bookingNoteEditedAt)}`
            : null
        }
      />

      <FinesSummary rentalId={rental.id} />

      <RentalDetailTabs
        datos={
          <>
            <ClientInfoSection rental={rental} canStartHandover={canStartHandover} editableVehicles={editableVehicles} />
            <RentalVehicleChangesSection changes={rental.vehicleChanges} autoAssigned={rental.vehicleAutoAssigned} />
            {webHoldView !== "hidden" && <RentalWebHoldSection rentalId={rental.id} hold={rental.webHold} />}
            {rental.webEdit && <RentalWebEditSection rentalId={rental.id} edit={rental.webEdit} />}
            <div className="flex flex-col gap-3">
              <SectionTitle>Datos de pago y retiro</SectionTitle>
              <DateInfoSection rental={rental} />
              {bookingInfoOptions && (
                <ScheduleEditSection
                  rental={rental}
                  canEditPickup={canEditPickup}
                  canEditReturn={canEditReturn}
                  bookingInfo={bookingInfoOptions}
                  price={priceEdit ?? undefined}
                />
              )}
              <RentalExtensionsSection extensions={resolvedExtensions} currency={currency} />
              <RentalTotalChangesSection changes={totalChanges.filter((c) => c.status !== "pending")} />
              <RentalPriceEditsSection
                edits={rental.priceEdits.map((e) => ({
                  ...e,
                  previousTotal: e.previousTotal != null ? Number(e.previousTotal) : null,
                  newTotal: Number(e.newTotal),
                }))}
              />
              {showPayments && (
                <PaymentsSection
                  hasContract={hasContract}
                  hasRealPaid={hasRealPaid}
                  totalRef={totalRef}
                  paidSoFar={paidSoFar}
                  balance={balance}
                  fromWeb={rental.origin === "vikrentcar"}
                  extras={extrasSummary}
                  discount={agreedDiscount}
                  currency={currency}
                  guarantees={guaranteeViews}
                  agreedGuarantee={agreed}
                />
              )}
            </div>
          </>
        }
        pagos={
          rental.cashMovements.length === 0 && !agreed ? (
            <TabEmpty>Sin pagos registrados.</TabEmpty>
          ) : (
            <PaymentHistorySection
              movements={movementRows}
              paymentMethods={paymentMethods}
              agreed={agreed}
              currency={currency}
            />
          )
        }
        documentos={
          /* Documentos del cliente (solo interno: no van al acta ni al email) */
          rental.documents.length === 0 ? (
            <TabEmpty>Sin documentos cargados.</TabEmpty>
          ) : (
            <DocumentsSection documents={rental.documents} />
          )
        }
        inspecciones={
          rental.inspections.length === 0 ? (
            <TabEmpty>Todavía no hay inspecciones registradas.</TabEmpty>
          ) : (
            <InspectionsSection rentalId={rental.id} inspections={rental.inspections} />
          )
        }
        whatsapp={
          conversation ? (
            <>
              <AutoRefresh intervalMs={15000} buildId={getBuildId()} />
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-foreground/50">{conversation.phoneE164}</p>
                <Link href={`/whatsapp/${conversation.id}`} className="text-xs font-medium underline">
                  Abrir en WhatsApp →
                </Link>
              </div>
              {rental.status !== "cancelled" && rental.status !== "out_of_service" ? (
                <SendUsdInfoButton
                  conversationId={conversation.id}
                  rentalId={rental.id}
                  suggestedLocale={suggestedConfirmationLocale(rental.language, conversation.phoneE164)}
                  windowOpen={conversationWindowOpen}
                />
              ) : null}
              <ConversationThread
                conversationId={conversation.id}
                messages={conversation.messages}
                windowOpen={conversationWindowOpen}
                templates={conversationTemplates}
                quickReplies={conversationQuickReplies}
              />
            </>
          ) : undefined
        }
      />

      {canStartHandover && !canStartHandoverNow && (
        <p className="rounded-lg bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-700 dark:text-amber-400">
          Asigná un vehículo arriba para poder iniciar la entrega.
        </p>
      )}

      {/* El botón para iniciar la entrega vive dentro de EditDetailsForm
          ("Guardar e iniciar entrega") para no perder ediciones sin guardar. */}

      <div className="flex gap-3">
        {canStartReturn && (
          <ButtonLink href={`/rentals/${rental.id}/return`} className="flex-1">
            Iniciar devolución
          </ButtonLink>
        )}
        <ButtonLink
          href="/rentals"
          variant="secondary"
          className={canStartReturn ? "" : "flex-1"}
        >
          Volver
        </ButtonLink>
      </div>

      {/* ¿Es un duplicado? (fusionar con otra reserva) y Eliminar reserva: dos
          acciones admin poco frecuentes, lado a lado en desktop (50% cada
          una); apiladas en mobile porque su contenido expandido (buscador,
          confirmación) no entra cómodo en la mitad de una pantalla chica. */}
      {(canMergeDuplicate || (rental.inspections.length === 0 && (isAdmin || rental.status === "reserved"))) && (
        <div className="flex flex-col gap-3 sm:flex-row">
          {/* Cancelar (todos los roles desde v280): una reserva que no se va
              a entregar queda "Cancelado" con sus pagos y notas, sin borrarla (v188). */}
          {rental.status === "reserved" && rental.inspections.length === 0 && (
            <div className="sm:flex-1">
              <CancelReservationSection
                rentalId={rental.id}
                clientName={rental.clientName}
                fromVikRentCar={rental.origin === "vikrentcar"}
              />
            </div>
          )}
          {/* ¿Es un duplicado? (admin): la reserva que se cargó en VikRentCar
              solo para bloquear el auto, mientras el alquiler real se entregó
              con otra carga en Andes. */}
          {canMergeDuplicate && (
            <div className="sm:flex-1">
              <MergeDuplicateSection duplicateId={rental.id} candidates={mergeCandidates} />
            </div>
          )}

          {/* Eliminar reserva (admin, solo si no tiene entrega/acta). Para
              reservas huérfanas: órdenes borradas en VikRentCar o cargas
              manuales erróneas. */}
          {isAdmin && rental.inspections.length === 0 && (
            <div className="sm:flex-1">
              <DangerZoneSection rentalId={rental.id} clientName={rental.clientName} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
