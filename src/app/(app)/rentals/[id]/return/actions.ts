"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { generateAndSendActa } from "@/lib/acta";
import { syncCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { paymentsToCashMovements } from "@/lib/cash";
import { paymentSchema } from "@/lib/payment-schema";
import { pendingEvidenceSchema } from "@/lib/pending-evidence-schema";
import { computeSettlement, rollupSettlement, withExtensionDays } from "@/lib/settlement";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { computeBalance, roundMoney, type ContractPricing } from "@/lib/contract";
import type { InspectionInput, SaveResult } from "@/lib/inspection-input";
import { resolveSignedContractVersionId } from "@/lib/contract-version";
import { KM_CORRECTION_SELECT, effectiveKm } from "@/lib/inspection-km";
import { contractPaidTotal, isUsdPricing, stampUsdValue } from "@/lib/rental-currency";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";

const damageSchema = z.object({
  id: z.string().optional(),
  view: z.enum(["top", "front", "rear", "left", "right", "interior"]),
  posX: z.number().min(0).max(1),
  posY: z.number().min(0).max(1),
  description: z.string().optional(),
  photoKey: z.string().optional(),
});

const settlementSchema = z
  .object({
    kmDriven: z.number(),
    includedKm: z.number(),
    extraKm: z.number(),
    extraKmRate: z.number(),
    extraKmCharge: z.number(),
    fuelMissingEighths: z.number(),
    fuelCharge: z.number(),
    // El atraso (días/horas) se recalcula en el servidor desde `Rental.endAt`
    // y la hora declarada; del cliente solo se toma el importe, que es
    // legítimamente ajustable igual que el de km extra o nafta.
    lateDays: z.number().optional(),
    lateHours: z.number().optional(),
    lateCharge: z.number().min(0).optional(),
    damageCharges: z.array(z.object({ description: z.string(), amount: z.number() })),
    damagesTotal: z.number(),
    subtotal: z.number(),
    deposit: z.number(),
    depositApplied: z.number(),
    balanceDue: z.number(),
    depositReturn: z.number(),
    payments: z.array(paymentSchema).optional(),
    // Compat: devoluciones de versiones anteriores a los pagos con medio real.
    method: z.enum(["efectivo", "transferencia", "retencion_deposito", "none"]).optional(),
    note: z.string().optional(),
  })
  .optional();

const saveSchema = z.object({
  rentalId: z.string().min(1),
  vehicleId: z.string().min(1, "Falta el vehículo"),
  language: z.enum(["es", "en"]),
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
  settlement: settlementSchema,
  // Hora real en que volvió el auto ("YYYY-MM-DDTHH:mm", hora de Mendoza).
  returnedAt: z.string().min(1).optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  pendingEvidence: pendingEvidenceSchema,
});

export async function saveReturn(input: InspectionInput): Promise<SaveResult> {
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
    include: {
      inspections: { select: { id: true, type: true, km: true, fuelLevel: true, kmCorrections: KM_CORRECTION_SELECT } },
      extensions: { select: { extraDays: true } },
    },
  });
  if (!rental) return { ok: false, error: "El alquiler no existe." };
  if (rental.status !== "active") {
    return { ok: false, error: "Solo se puede devolver un alquiler activo." };
  }
  // Reserva en dólares (v279): la liquidación es en US$ (sale del contrato) y
  // cada pago nuevo guarda lo que vale en dólares al dólar de precios de hoy.
  const isUsd = isUsdPricing(rental.pricing);
  const usdFxToday = isUsd ? (await getPricingFx()).rate : null;
  if (isUsd && !(usdFxToday && usdFxToday > 0)) {
    return { ok: false, error: "No hay dólar de precios cargado: cargalo en Vehículos → Tarifas → Precios en USD." };
  }
  const handover = rental.inspections.find((i) => i.type === "handover");
  if (!handover) return { ok: false, error: "Este alquiler no tiene entrega registrada." };
  if (rental.inspections.some((i) => i.type === "return_")) {
    return { ok: false, error: "Ya existe un acta de devolución para este alquiler." };
  }

  // Km de entrega corregido por un admin si lo hay (v259): un 970.000 mal
  // tipeado no puede trabar la devolución ni cobrar km extra de más.
  const handoverKm = effectiveKm(handover);
  // El km de devolución no puede ser menor al de entrega.
  if (data.km < handoverKm) {
    return { ok: false, error: `El kilometraje no puede ser menor al de entrega (${handoverKm.toLocaleString("es-AR")} km).` };
  }

  // Hora real en que volvió el auto. Es un dato declarado por el empleado (no
  // verificable, igual que el km), pero sí se acota a lo posible: no puede ser
  // anterior al retiro ni futura — un error de tipeo ahí se traduce en un
  // cargo por atraso inventado, o en perder el que correspondía.
  let returnedAt: Date | null = null;
  if (data.returnedAt) {
    const parsedDate = mendozaWallTimeToUtc(data.returnedAt);
    if (Number.isNaN(parsedDate.getTime())) {
      return { ok: false, error: "La hora de devolución no es válida." };
    }
    if (parsedDate < rental.startAt) {
      return { ok: false, error: "La hora de devolución no puede ser anterior al retiro." };
    }
    // Margen por el reloj del dispositivo, que puede estar unos minutos adelantado.
    if (parsedDate.getTime() > Date.now() + 10 * 60_000) {
      return { ok: false, error: "La hora de devolución no puede ser futura." };
    }
    returnedAt = parsedDate;
  }

  // La liquidación que firma el cliente no se persiste tal cual la manda el
  // cliente: kmDriven/includedKm/extraKm/fuelMissingEighths y sobre todo los
  // totales (subtotal, saldo a cobrar, depósito a devolver) se recalculan acá
  // a partir de datos de confianza (la entrega y `Rental.pricing`, ambos ya
  // en la base) en vez de aceptar la aritmética que mandó el cliente — el
  // empleado sigue pudiendo editar los importes de km extra/nafta/daños/
  // depósito (son legítimamente ajustables), pero no puede hacer que el
  // saldo final quede desacoplado de esos importes.
  const savedLines = ((rental.pricing ?? {}) as ContractPricing).payments ?? [];
  const settlementForPersist = data.settlement
    ? rollupSettlement({
        ...computeSettlement({
          handoverKm,
          returnKm: data.km,
          handoverFuel: handover.fuelLevel,
          returnFuel: data.fuelLevel,
          // Con los días de las extensiones (v245), igual que el wizard.
          pricing: withExtensionDays(rental.pricing as ContractPricing | null, rental.extensions ?? []),
          // El atraso se mide contra la devolución pactada que hay en la base,
          // no contra una fecha que venga del cliente.
          endAt: rental.endAt,
          returnedAt,
          newDamages: data.newDamages,
        }),
        extraKmCharge: data.settlement.extraKmCharge,
        fuelCharge: data.settlement.fuelCharge,
        lateCharge: data.settlement.lateCharge ?? 0,
        deposit: data.settlement.deposit,
        damageCharges: data.settlement.damageCharges,
        // El schema no deja pasar `usdValue` del cliente: una línea ya
        // vinculada a Caja toma el de la reserva; una nueva, el dólar de hoy.
        payments: isUsd
          ? data.settlement.payments?.map(
              (p) =>
                (p.cashMovementId && savedLines.find((l) => l.cashMovementId === p.cashMovementId)) ||
                stampUsdValue(p, usdFxToday),
            )
          : data.settlement.payments,
        method: data.settlement.method,
        note: data.settlement.note,
      })
    : undefined;

  // Contrato que firmó el cliente: el que le mostró el wizard (ver
  // `resolveSignedContractVersionId`). Queda fijo en la inspección para que el
  // acta regenerada nunca cambie aunque se edite Configuración → Contrato.
  const contractVersionId = await resolveSignedContractVersionId(data.contractVersionId);

  let inspection;
  try {
    inspection = await prisma.$transaction(async (tx) => {
      const insp = await tx.inspection.create({
        data: {
          type: "return_",
          rentalId: rental.id,
          vehicleId: data.vehicleId,
          userId: user.id,
          userName: displayName(user),
          km: data.km,
          fuelLevel: data.fuelLevel,
          checklistResponses: data.checklist,
          observations: data.observations ?? null,
          signatureUrl: data.signatureKey ?? null,
          signerName: data.signerName,
          contractVersionId,
          settlement: settlementForPersist ?? undefined,
          returnedAt,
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
              vehicleId: data.vehicleId,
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

      await tx.rental.update({
        where: { id: rental.id },
        data: { status: "finished", language: data.language },
      });
      await tx.vehicle.update({
        where: { id: data.vehicleId },
        data: { status: "available", currentKm: data.km },
      });
      await autoUnverifyRental(tx, rental.id, "Se registró la devolución (liquidación y pagos).");

      // Cada pago anotado en la liquidación queda también como ingreso en Caja,
      // vinculado a esta reserva — el empleado no lo anota dos veces. Las
      // líneas con `cashMovementId` ya tienen su movimiento (cargadas antes
      // vía "Agregar pago", o importadas del sync): no se recrean.
      const newPayments = settlementForPersist?.payments?.filter((p) => !p.cashMovementId) ?? [];
      let incomeRows: Prisma.CashMovementCreateManyInput[] = [];
      if (newPayments.length) {
        incomeRows = paymentsToCashMovements(newPayments, {
            rentalId: rental.id,
            createdById: user.id,
            createdByName: displayName(user),
            description: `Ingreso de devolución — ${rental.clientName}`,
          });
        await tx.cashMovement.createMany({ data: incomeRows });
        // Comisión automática del medio de pago de cada ingreso (si la tiene).
        for (const row of incomeRows) {
          await syncCommission(tx, row.id!, { id: user.id, name: displayName(user) });
          await syncAutoInvoice(tx, row.id!);
        }
      }

      // El "Total" del contrato (cargado en la entrega) nunca incluye los
      // cargos de la devolución (km extra/nafta/daños no cubiertos por la
      // garantía) — sin esto, cobrar esos cargos (en la propia Liquidación o
      // después con "Agregar pago") deja un saldo falso: "paga" sube pero
      // "total" no, así que el contrato parece sobrepagado por exactamente lo
      // que en realidad se cobró de más por derecho. Se suma `balanceDue`
      // (neto de lo que ya cubre la garantía) al total ni bien se guarda la
      // devolución, y se mergean los pagos de la liquidación a
      // `pricing.payments` (hasta ahora quedaban solo en el acta/Caja, nunca
      // en el contrato) — así el saldo del contrato queda correcto desde el
      // primer momento, se haya cobrado ya o quede pendiente.
      const pricing = (rental.pricing ?? {}) as ContractPricing;
      if (settlementForPersist && pricing.total != null) {
        let rowIdx = 0;
        const settlementPaymentsWithRef = (settlementForPersist.payments ?? []).map((p) =>
          p.cashMovementId ? p : { ...p, cashMovementId: incomeRows[rowIdx++]!.id },
        );
        const nextPayments = [...(pricing.payments ?? []), ...settlementPaymentsWithRef];
        // En la moneda del contrato: en dólares, lo que salda cada línea en US$.
        const nextPaid = contractPaidTotal(pricing, nextPayments);
        const nextTotal = roundMoney(pricing.total + settlementForPersist.balanceDue);
        await tx.rental.update({
          where: { id: rental.id },
          data: {
            pricing: {
              ...pricing,
              total: nextTotal,
              payments: nextPayments,
              paid: nextPaid,
              balance: computeBalance({ total: nextTotal, sena: pricing.sena, paid: nextPaid }) ?? undefined,
            } satisfies ContractPricing,
          },
        });
      }

      return insp;
    });
  } catch (e) {
    // Dos guardados concurrentes para la misma reserva: el
    // `@@unique([rentalId, type])` de Inspection choca acá y aborta toda la
    // transacción (nada de acta/cobro/cambio de estado duplicado).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: "Ya se guardó una devolución para este alquiler (recargá la página)." };
    }
    throw e;
  }

  // Si quedó evidencia pendiente de subir ("avanzar sin señal"), el acta se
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
