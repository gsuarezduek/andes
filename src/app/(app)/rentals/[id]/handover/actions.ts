"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { generateAndSendActa } from "@/lib/acta";
import { syncCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { paymentsToCashMovements } from "@/lib/cash";
import { paymentSchema } from "@/lib/payment-schema";
import { isClientNameMissing } from "@/lib/remote-signature";
import { pendingEvidenceSchema } from "@/lib/pending-evidence-schema";
import { findOverlappingRental, overlapErrorMessage } from "@/lib/rental-overlap";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import {
  computeBalance,
  deductibleConditions,
  deductiblesFor,
  formatMoney,
  kmPackPriceFor,
  mergeLinkedPayments,
  roundMoney,
  sameLinkedPayments,
  type ContractPricing,
} from "@/lib/contract";
import type { InspectionInput, SaveResult } from "@/lib/inspection-input";
import { resolveSignedContractVersionId } from "@/lib/contract-version";
import { logVehicleChange } from "@/lib/rental-vehicle-changes";
import { scheduleRentalWebHold } from "@/lib/rental-web-hold/server";
import { readAgreedDiscount } from "@/lib/agreed-discount";
import { contractPaidTotal, isUsdPricing, stampUsdValue, toUsd } from "@/lib/rental-currency";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";
import { PICKUP_RETURN_MODES, parsePickupTime, pickupChangeNote, pickupPeriod, pickupTimeIssue } from "@/lib/pickup-time";

const optNum = z.number().nonnegative().optional();
const pricingSchema = z
  .object({
    place: z.string().optional(),
    dailyRate: optNum,
    days: optNum,
    insuranceUpgrade: z.boolean().optional(),
    deductible: optNum,
    kmPerDay: optNum,
    extraKmRate: optNum,
    kmPacks: optNum,
    kmPackPrice: optNum,
    unlimitedKm: z.boolean().optional(),
    extraHourPercent: optNum,
    kmIncluded: optNum, // compat
    extraHourRate: optNum, // compat
    accessoriesDesc: z.string().optional(),
    accessoriesAmount: optNum,
    total: optNum,
    sena: optNum,
    paid: optNum,
    balance: optNum,
    deposit: optNum,
    guaranteeForm: z.string().optional(),
    payments: z.array(paymentSchema).optional(),
  })
  .optional();

const damageSchema = z.object({
  id: z.string().optional(),
  view: z.enum(["top", "front", "rear", "left", "right", "interior"]),
  posX: z.number().min(0).max(1),
  posY: z.number().min(0).max(1),
  description: z.string().optional(),
  photoKey: z.string().optional(),
});

const saveSchema = z.object({
  rentalId: z.string().min(1),
  vehicleId: z.string().min(1, "Falta asignar un vehículo"),
  language: z.enum(["es", "en"]),
  clientName: z.string().trim().min(1, "Falta el nombre del cliente"),
  clientEmail: z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined),
    z.email("Email inválido").optional(),
  ),
  clientPhone: z.string().trim().optional(),
  clientDocNumber: z.string().trim().optional(),
  clientAddress: z.string().trim().optional(),
  km: z.number().int().nonnegative(),
  fuelLevel: z.number().int().min(0).max(16),
  checklist: z.record(z.string(), z.enum(["ok", "fail"])),
  observations: z.string().optional(),
  newDamages: z.array(damageSchema),
  photoKeys: z.array(z.string()),
  videoKey: z.string().optional(),
  // Opcional: puede venir sin subir todavía (ver `pendingEvidence`, "avanzar
  // sin señal"). Se exige alguna de las dos más abajo, fuera del schema.
  signatureKey: z.string().min(1, "Falta la firma del cliente").optional(),
  signerName: z.string().min(1, "Falta la aclaración de la firma"),
  contractVersionId: z.string().min(1).nullable().optional(),
  licenseExpiry: z.string().optional(), // "YYYY-MM-DD"
  pricing: pricingSchema,
  documents: z
    .array(
      z.object({
        kind: z.enum(["license", "dni", "passport"]),
        key: z.string().min(1),
        localId: z.string().min(1),
        holderName: z.string().trim().optional(),
      }),
    )
    .optional(),
  additionalDrivers: z
    .array(z.object({ name: z.string().trim().min(1) }))
    .optional(),
  // Hora real de salida, si no es la pactada (v293, ver `PickupInput`).
  pickup: z
    .object({
      at: z.string().min(1),
      returnMode: z.enum(PICKUP_RETURN_MODES),
      charge: z.number().positive().optional(),
    })
    .optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  pendingEvidence: pendingEvidenceSchema,
});

export async function saveHandover(input: InspectionInput): Promise<SaveResult> {
  const user = await requireUser();

  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;
  // La firma tiene que existir de alguna forma: ya subida, o capturada
  // localmente y pendiente de subir ("avanzar sin señal" — ver `pendingEvidence`).
  const hasPendingSignature = data.pendingEvidence?.some((e) => e.kind === "signature") ?? false;
  if (!data.signatureKey && !hasPendingSignature) {
    return { ok: false, error: "Falta la firma del cliente." };
  }

  const rental = await prisma.rental.findUnique({
    where: { id: data.rentalId },
    include: { inspections: { where: { type: "handover" }, select: { id: true } } },
  });
  if (!rental) return { ok: false, error: "El alquiler no existe." };
  if (rental.status !== "reserved") {
    return { ok: false, error: "Este alquiler ya tiene la entrega registrada o no está reservado." };
  }
  if (rental.inspections.length > 0) {
    return { ok: false, error: "Ya existe un acta de entrega para este alquiler." };
  }
  // Reserva en dólares (v278): el contrato sigue en dólares y cada pago nuevo
  // de la entrega vale en dólares al dólar de precios de hoy.
  const usdFxToday = isUsdPricing(rental.pricing) ? (await getPricingFx()).rate : null;
  if (isUsdPricing(rental.pricing) && usdFxToday == null) {
    return { ok: false, error: "La reserva está en dólares y no hay dólar de precios cargado." };
  }

  const vehicle = await prisma.vehicle.findUnique({ where: { id: data.vehicleId } });
  if (!vehicle) return { ok: false, error: "El vehículo no existe." };
  if (vehicle.archivedAt) return { ok: false, error: "Ese vehículo está archivado." };
  // El vehículo puede haber cambiado dentro del wizard (ver `fetchHandoverVehicle`)
  // o venir de una reserva "sin unidad asignada" — revalidar acá que siga libre
  // en estas fechas, no solo confiar en el chequeo que se hizo al elegirlo.
  const clash = await findOverlappingRental(vehicle.id, rental.startAt, rental.endAt, rental.id, { ignoreHolds: true });
  if (clash) return { ok: false, error: overlapErrorMessage(clash) };

  // Hora real de salida (v293). El choque de arriba se mira con lo pactado: el
  // auto ya está acá, así que las horas de antes no frenan la entrega.
  let period: { startAt: Date; endAt: Date } | null = null;
  if (data.pickup) {
    const at = parsePickupTime(data.pickup.at);
    if (!at) return { ok: false, error: "La hora en que salió el auto no es válida." };
    const issue = pickupTimeIssue(at, rental.startAt, rental.endAt, new Date());
    if (issue) return { ok: false, error: issue };
    period = pickupPeriod(rental.startAt, rental.endAt, at, data.pickup.returnMode);
  }
  const endChanged = period != null && period.endAt.getTime() !== rental.endAt.getTime();
  const pickupCharge = data.pickup?.returnMode === "charge" && data.pricing?.total != null ? (data.pickup.charge ?? 0) : 0;

  // Contrato que firmó el cliente: el que le mostró el wizard (ver
  // `resolveSignedContractVersionId`). Queda fijo en la inspección para que el
  // acta regenerada nunca cambie aunque se edite Configuración → Contrato.
  const contractVersionId = await resolveSignedContractVersionId(data.contractVersionId);

  let inspection;
  try {
    inspection = await prisma.$transaction(async (tx) => {
      const insp = await tx.inspection.create({
        data: {
          type: "handover",
          rentalId: rental.id,
          vehicleId: vehicle.id,
          userId: user.id,
          userName: displayName(user),
          km: data.km,
          fuelLevel: data.fuelLevel,
          checklistResponses: data.checklist,
          observations: data.observations ?? null,
          signatureUrl: data.signatureKey ?? null,
          signerName: data.signerName,
          contractVersionId,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
          pendingEvidence: data.pendingEvidence?.length ? data.pendingEvidence : undefined,
          media: {
            create: [
              ...data.photoKeys.map((key) => ({
                type: "photo" as const,
                url: key,
                capturedAt: new Date(),
              })),
              ...(data.videoKey
                ? [{ type: "video" as const, url: data.videoKey, capturedAt: new Date() }]
                : []),
            ],
          },
          damages: {
            create: data.newDamages.map((d) => ({
              id: d.id,
              vehicleId: vehicle.id,
              view: d.view,
              posX: d.posX,
              posY: d.posY,
              description: d.description ?? null,
              photoUrl: d.photoKey ?? null,
              reportedById: user.id,
              reportedByName: displayName(user),
            })),
          },
        },
      });

      const licenseExpiry = data.licenseExpiry
        ? mendozaWallTimeToUtc(`${data.licenseExpiry}T12:00`)
        : undefined;
      const hasPricing =
        data.pricing && Object.values(data.pricing).some((v) => v !== undefined && v !== "");

      // Pagos: las líneas que ya están en Caja (seña, "Agregar pago", import
      // de VikRentCar) se toman de la base, no del wizard — un borrador viejo
      // del celular, o uno abierto antes de que entrara una seña, las borraba
      // del contrato y quedaban solo en Caja (el cobro no descontaba del
      // saldo). Se leen dentro de la transacción para no perder una seña que
      // entre mientras se guarda. Las líneas nuevas crean su ingreso en Caja
      // más abajo y quedan vinculadas con su `cashMovementId`.
      const current = await tx.rental.findUnique({ where: { id: rental.id }, select: { pricing: true } });
      const savedPayments = ((current?.pricing ?? {}) as ContractPricing).payments ?? [];
      const incomingPayments = data.pricing?.payments ?? [];
      const mergedPayments = mergeLinkedPayments(savedPayments, incomingPayments);
      const newPayments = mergedPayments.filter((p) => !p.cashMovementId);
      const incomeRows = newPayments.length
        ? paymentsToCashMovements(newPayments, {
            rentalId: rental.id,
            createdById: user.id,
            createdByName: displayName(user),
            description: `Ingreso de entrega — ${data.clientName}`,
          })
        : [];
      let rowIdx = 0;
      const payments = mergedPayments.map((p) =>
        p.cashMovementId ? p : { ...p, cashMovementId: incomeRows[rowIdx++]!.id },
      );
      let pricingToSave: ContractPricing | undefined = data.pricing;
      // Descuento acordado (v248): el wizard no lo edita, así que se conserva
      // el guardado mientras el total siga siendo el mismo. Si en la entrega
      // cambiaron el total, el descuento de antes ya no describe el precio.
      const savedPricing = (current?.pricing ?? {}) as ContractPricing;
      const savedDiscount = readAgreedDiscount(savedPricing);
      const savedTotal = savedPricing.total ?? (rental.bookingTotal != null ? Number(rental.bookingTotal) : null);
      if (
        hasPricing &&
        data.pricing &&
        savedDiscount &&
        savedTotal != null &&
        data.pricing.total != null &&
        // El cargo por retiro anticipado (v293) no toca lo acordado.
        Math.abs(data.pricing.total - pickupCharge - savedTotal) < 1
      ) {
        pricingToSave = { ...data.pricing, discount: savedDiscount };
      }
      if (pricingToSave && pickupCharge > 0) {
        pricingToSave = { ...pricingToSave, earlyPickupCharge: pickupCharge };
      }
      // La moneda la manda la reserva, nunca el wizard (v278).
      if (hasPricing && pricingToSave && isUsdPricing(savedPricing)) {
        pricingToSave = { ...pricingToSave, currency: "usd", usdRate: savedPricing.usdRate };
      }
      if (hasPricing && pricingToSave && payments.length) {
        const usd = isUsdPricing(pricingToSave);
        // Las líneas ya guardadas traen su valor en dólares; las nuevas, al dólar de hoy.
        const lines = usd
          ? payments.map((p) => (p.usdValue != null ? p : stampUsdValue(p, usdFxToday)))
          : payments;
        const paid = contractPaidTotal(pricingToSave, lines);
        const wizardPaid = pricingToSave.paid;
        pricingToSave = { ...pricingToSave, payments: lines, paid };
        // Se restauró (o descartó) alguna línea que ya estaba en Caja, o (en
        // dólares) el dólar del wizard no es el de ahora: el saldo quedó viejo.
        const stale =
          !sameLinkedPayments(savedPayments, incomingPayments) ||
          (usd && (wizardPaid == null || Math.abs(wizardPaid - paid) >= 0.01));
        if (stale && pricingToSave.total != null) {
          pricingToSave.balance =
            computeBalance({ total: pricingToSave.total, sena: pricingToSave.sena, paid }) ?? undefined;
        }
      }

      await tx.rental.update({
        where: { id: rental.id },
        data: {
          status: "active",
          vehicleId: vehicle.id,
          // Solo la devolución marca `datesEditedAt`: con el auto entregado el
          // sync ya no toca el retiro, y marcarlo por el retiro solo haría que
          // deje de traer las extensiones cargadas en VikRentCar (v293).
          ...(period ? { startAt: period.startAt, endAt: period.endAt } : {}),
          ...(endChanged ? { datesEditedAt: new Date() } : {}),
          language: data.language,
          // Estos 5 campos son de solo lectura en el wizard (se editan en el
          // detalle del alquiler, o el cliente los completa él mismo desde
          // /sign/[id] mientras sigue la entrega en vivo — ver
          // `/api/sign/[id]/contact`). Si el draft trae un valor vacío (o,
          // para el nombre, el sentinel "Sin nombre" con el que arrancó el
          // wizard), NO hay que pisar lo que ya esté en la base: podría ser
          // justo lo que el cliente acaba de cargar por esa vía, después de
          // que el wizard se abrió con el campo todavía vacío (`clientName`
          // es obligatorio en el wizard, así que siempre viaja — por eso
          // compara contra el sentinel en vez de contra vacío).
          clientName:
            isClientNameMissing(data.clientName) && !isClientNameMissing(rental.clientName)
              ? rental.clientName
              : data.clientName,
          clientEmail: data.clientEmail || rental.clientEmail,
          clientPhone: data.clientPhone || rental.clientPhone,
          clientDocNumber: data.clientDocNumber || rental.clientDocNumber,
          clientAddress: data.clientAddress || rental.clientAddress,
          ...(licenseExpiry ? { licenseExpiry } : {}),
          ...(hasPricing ? { pricing: pricingToSave } : {}),
          ...(data.additionalDrivers?.length
            ? { additionalDrivers: data.additionalDrivers }
            : {}),
        },
      });
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { status: "rented", currentKm: data.km },
      });
      // Se entregó otro auto que el asignado: queda en el historial (v187).
      await logVehicleChange(
        {
          rentalId: rental.id,
          fromVehicleId: rental.vehicleId,
          toVehicleId: vehicle.id,
          source: "employee",
          reason: rental.vehicleId ? "Se entregó otro auto que el asignado." : "Auto elegido en la entrega.",
          actor: { id: user.id, name: displayName(user) },
        },
        tx,
      );
      if (period) {
        const currency = isUsdPricing(savedPricing) ? "usd" : "ars";
        const chargeLabel = pickupCharge > 0 ? formatMoney(pickupCharge, currency) : null;
        // La hora pactada deja de estar en la reserva: queda escrita en una
        // nota ya resuelta (historial, sin aviso en los listados).
        const actor = { id: user.id, name: displayName(user) };
        await tx.rentalNote.create({
          data: {
            rentalId: rental.id,
            text: pickupChangeNote({
              agreed: rental.startAt,
              actual: period.startAt,
              endAt: rental.endAt,
              nextEndAt: period.endAt,
              chargeLabel,
            }),
            createdById: actor.id,
            createdByName: actor.name,
            resolvedById: actor.id,
            resolvedByName: actor.name,
            resolvedAt: new Date(),
          },
        });
        if (pickupCharge > 0) {
          await tx.rentalPriceEdit.create({
            data: {
              rentalId: rental.id,
              previousTotal: roundMoney(data.pricing!.total! - pickupCharge),
              newTotal: data.pricing!.total!,
              previousCurrency: currency,
              currency,
              summary: `Retiro anticipado: +${chargeLabel}`,
              createdById: actor.id,
              createdByName: actor.name,
            },
          });
        }
      }
      await autoUnverifyRental(tx, rental.id, "Se registró la entrega (contrato y pagos).");

      // Cada pago anotado en "Condiciones" queda también como ingreso en Caja,
      // vinculado a esta reserva — el empleado no lo anota dos veces. Las
      // líneas que ya traían `cashMovementId` (cargadas antes de la entrega
      // vía "Agregar pago", o importadas del sync) ya tienen su movimiento:
      // no se recrea, para no contarlas dos veces. `incomeRows` se armó
      // arriba, junto con los pagos del contrato.
      if (incomeRows.length) {
        await tx.cashMovement.createMany({ data: incomeRows });
        // Comisión automática del medio de pago de cada ingreso (si la tiene).
        for (const row of incomeRows) {
          await syncCommission(tx, row.id!, { id: user.id, name: displayName(user) });
          await syncAutoInvoice(tx, row.id!);
        }
      }

      // Documentos del cliente (licencia/DNI/pasaporte): evidencia interna.
      // Solo los que ya subieron; los pendientes llegan después vía
      // `attachInspectionEvidence` (mismo `localId` como id real de la fila).
      if (data.documents?.length) {
        await tx.rentalDocument.createMany({
          data: data.documents.map((doc) => ({
            id: doc.localId,
            rentalId: rental.id,
            kind: doc.kind,
            url: doc.key,
            holderName: doc.holderName || null,
            uploadedById: user.id,
          })),
        });
      }

      return insp;
    });
  } catch (e) {
    // Dos guardados concurrentes para la misma reserva (dos empleados, o un
    // doble-tap): el `@@unique([rentalId, type])` de Inspection choca acá y
    // aborta toda la transacción (nada de acta/cobro/cambio de estado
    // duplicado) — se lo comunicamos como un resultado normal, no un crash.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: "Ya se guardó una entrega para este alquiler (recargá la página)." };
    }
    throw e;
  }

  // Se entregó otro auto: si la reserva estaba publicada en la web (v201),
  // la orden pasa a ese auto.
  // Lo mismo con una hora de retiro o de devolución distinta (v293).
  if (rental.vehicleId !== vehicle.id || period) scheduleRentalWebHold(rental.id, displayName(user));

  // Post-guardado asíncrono: PDF + emails, sin bloquear la confirmación. Si
  // quedó evidencia pendiente de subir ("avanzar sin señal"), el acta se
  // genera recién cuando termine de subirse todo (`attachInspectionEvidence`
  // dispara este mismo `generateAndSendActa` al completarse).
  if (!data.pendingEvidence?.length) {
    after(async () => {
      try {
        await generateAndSendActa(inspection.id);
      } catch (e) {
        console.error("acta generation failed", e);
      }
    });
  }

  revalidatePath(`/rentals/${rental.id}`);
  revalidatePath("/rentals");
  return { ok: true, inspectionId: inspection.id };
}

export type FetchHandoverVehicleResult =
  | {
      ok: true;
      vehicle: {
        id: string;
        label: string;
        currentKm: number;
        maxFuel?: number;
        kmPackPrice: number | null;
        deductible: number | null;
        deductibleReduced: number | null;
      };
      existingDamages: { posX: number; posY: number; description: string | null }[];
    }
  | { ok: false; error: string };

/**
 * Vuelve a buscar los datos de un vehículo (km, nafta, daños activos) para
 * cambiar la unidad DURANTE la entrega — ej. el checklist encuentra una falla
 * (luces, etc.) y hay que asignar otro auto sin perder lo ya cargado (cliente,
 * documentos). No persiste nada: el `vehicleId` nuevo se guarda recién al
 * confirmar la entrega, igual que el resto del borrador. Solo mientras la
 * reserva sigue `reserved` y sin acta de entrega todavía.
 */
export async function fetchHandoverVehicle(
  rentalId: string,
  vehicleId: string,
): Promise<FetchHandoverVehicleResult> {
  await requireUser();

  const rental = await prisma.rental.findUnique({
    where: { id: rentalId },
    include: { inspections: { where: { type: "handover" }, select: { id: true } } },
  });
  if (!rental) return { ok: false, error: "El alquiler no existe." };
  if (rental.status !== "reserved" || rental.inspections.length > 0) {
    return { ok: false, error: "Ya no se puede cambiar la unidad: la entrega ya se guardó." };
  }

  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: {
      id: true,
      plate: true,
      name: true,
      brand: true,
      model: true,
      currentKm: true,
      fuelLevels: true,
      archivedAt: true,
      isTruck: true,
    },
  });
  if (!vehicle) return { ok: false, error: "El vehículo no existe." };
  if (vehicle.archivedAt) return { ok: false, error: "Ese vehículo está archivado." };

  const clash = await findOverlappingRental(vehicle.id, rental.startAt, rental.endAt, rental.id, { ignoreHolds: true });
  if (clash) return { ok: false, error: overlapErrorMessage(clash) };

  const [existingDamages, conditions] = await Promise.all([
    prisma.damage.findMany({
      where: { vehicleId: vehicle.id, repaired: false, view: "top" },
      select: { posX: true, posY: true, description: true },
    }),
    prisma.conditionSettings.findUnique({
      where: { id: 1 },
      select: {
        kmPackPrice: true,
        kmPackPriceTruck: true,
        deductible: true,
        deductibleReduced: true,
        deductibleTruck: true,
        deductibleReducedTruck: true,
      },
    }),
  ]);

  // Reserva en dólares (v278): los precios de Condiciones (en pesos) se pasan
  // al dólar con que se pasó la reserva, igual que en la página de la entrega.
  const usdRate = isUsdPricing(rental.pricing) ? ((rental.pricing as ContractPricing).usdRate ?? null) : null;
  const money = (n: number | null, decimals: number) => (n != null && usdRate ? toUsd(n, usdRate, decimals) : n);
  const deductibles = deductiblesFor(vehicle.isTruck, deductibleConditions(conditions));
  return {
    ok: true,
    vehicle: {
      id: vehicle.id,
      label: vehicleLabelWithPlate(vehicle),
      currentKm: vehicle.currentKm,
      maxFuel: vehicle.fuelLevels,
      kmPackPrice: money(
        kmPackPriceFor(vehicle.isTruck, {
          kmPackPrice: conditions?.kmPackPrice ? Number(conditions.kmPackPrice) : null,
          kmPackPriceTruck: conditions?.kmPackPriceTruck ? Number(conditions.kmPackPriceTruck) : null,
        }),
        2,
      ),
      // Franquicia: camionetas y autos tienen valores distintos (deductiblesFor).
      deductible: money(deductibles.deductible, 0),
      deductibleReduced: money(deductibles.deductibleReduced, 0),
    },
    existingDamages,
  };
}
