import "server-only";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { vikRentCarUnixToUtc } from "@/lib/datetime";
import { resolveLocale } from "@/lib/i18n/config";
import { roundMoney, type ContractPricing, type RentalPayment } from "@/lib/contract";
import type { RawBooking, RawOptional } from "./types";
import { resolveOptionals } from "./optionals";
import { toBookingReceipts } from "@/lib/booking-receipts";
import { effectiveClientName } from "./client-name";
import { syncCommission } from "@/lib/commissions-sync";
import { syncAutoInvoice } from "@/lib/auto-invoice";
import { autoUnverifyRental } from "@/lib/rental-verification-server";
import { extensionExtraDays } from "@/lib/rental-extension";
import { shouldTrackTotalChange, totalDifference } from "@/lib/rental-total-change";
import { AUTO_IMPORT_CREATOR_LABEL } from "@/lib/cash";
import { planAutoAssignment, relocateClashingAutoAssignments, resolveWebUnit } from "./unit-assignment";
import { syncChangeReason, type UnitTarget } from "./unit-assignment-plan";
import { logSyncVehicleChange, vehicleLabels } from "@/lib/rental-vehicle-changes";
import { isUsdPricing, stampUsdValue, withPaymentLines } from "@/lib/rental-currency";
import { getPricingFx } from "@/lib/usd-pricing/fx-server";

/** ¿Cambió un importe (Decimal de Prisma | null vs. número | null)? */
function decimalChanged(prev: { toString(): string } | null, next: number | null): boolean {
  return Math.abs(Number(prev ?? 0) - (next ?? 0)) > 0.005; // null ≡ 0
}

export type Outcome = "imported" | "updated" | "cancelled" | "skipped";

export async function upsertBooking(b: RawBooking, optionals: RawOptional[] = []): Promise<Outcome> {
  const existing = await prisma.rental.findUnique({
    where: { wpBookingId: b.wpBookingId },
    include: { inspections: { select: { id: true }, take: 1 } },
  });
  const hasInspection = (existing?.inspections.length ?? 0) > 0;

  // Cancelación: solo si aún no hay entrega registrada (inmutabilidad).
  if (b.status === "cancelled") {
    if (!existing) return "skipped";
    if (hasInspection || existing.status === "cancelled") return "skipped";
    await prisma.rental.update({
      where: { id: existing.id },
      data: { status: "cancelled" },
    });
    return "cancelled";
  }

  // Solo importamos confirmadas (y standby si está habilitado).
  if (b.status !== "confirmed" && !(b.status === "standby" && env.sync.includeStandby)) {
    return "skipped";
  }

  const vehicleId = await resolveVehicleId(b.idcar, b.carindex);
  const language = resolveLocale(b.lang);
  const startAt = vikRentCarUnixToUtc(b.startUnix);
  const endAt = vikRentCarUnixToUtc(b.endUnix);
  const booking = bookingFacts(b, optionals);
  // Si no hay nombre real, se toma de la 1ª línea de la nota (convención del staff).
  const clientName = effectiveClientName(b.clientName, b.custData);

  if (!existing) {
    // Sin unidad de la web: el sync elige una libre del modelo (v133). Con
    // unidad de la web: esa, salvo que en Andes ya esté ocupada por algo que no
    // se puede mover (v158).
    const none = { vehicleId: null, autoAssigned: false };
    const target =
      vehicleId != null
        ? await resolveWebUnit(vehicleId, b.idcar, none, { startAt, endAt })
        : ((await planAutoAssignment(none, b.idcar, { startAt, endAt })) ?? none);
    const rental = await prisma.rental.create({
      data: {
        origin: "vikrentcar",
        wpBookingId: b.wpBookingId,
        status: "reserved",
        vehicleId: target.vehicleId,
        vehicleAutoAssigned: target.autoAssigned,
        language,
        startAt,
        endAt,
        clientName,
        clientEmail: b.clientEmail,
        clientPhone: b.clientPhone,
        clientDocNumber: b.clientDocNumber,
        clientCountry: b.clientCountry,
        ...booking,
      },
    });
    await logSyncAssignment(rental.id, vehicleId, { vehicleId: null, autoAssigned: false }, target);
    if (vehicleId != null && target.vehicleId === vehicleId) {
      await relocateClashingAutoAssignments(vehicleId, { startAt, endAt }, rental.id);
    }
    await upsertWpPaymentMethodCatalog(b.paymentMethod);
    await importBookingPayment(rental.id, null, b.paid, b.paymentMethod, b.wpBookingId, clientName);
    return "imported";
  }

  // ¿Cambió la fecha de devolución en VikRentCar (extensión)? Normalmente
  // VikRentCar es la única fuente de verdad de las fechas de una reserva
  // importada, salvo que ya se haya registrado una extensión con cargo desde
  // Andes (`datesEditedAt`, ver `extendRental`) — ahí Andes pasa a mandar,
  // para no perder el cargo ya cobrado si la web trae otra fecha después.
  const returnChangedInWp = endAt.getTime() !== existing.endAt.getTime();
  const datesEdited = existing.datesEditedAt != null;

  // No tocamos fechas/vehículo/datos del cliente de una reserva que ya arrancó
  // el flujo físico (entrega/devolución) ni las cerradas — eso es terreno del
  // empleado. ÚNICA excepción de fecha: si una reserva ACTIVA (entregada, sin
  // devolución aún) extendió su fecha de devolución en la web, traemos SOLO esa
  // fecha.
  //
  // Lo económico (total/pagado) es distinto: es solo referencia + lo que se
  // importa a Caja (idempotente por delta, nunca pisa nada cargado a mano), así
  // que SIGUE trayéndose siempre, sin importar el estado — sin esto, un pago
  // cargado en VikRentCar después de entregar/devolver el auto se perdía (solo
  // se traía la primera corrida, mientras la reserva seguía "reserved").
  if (hasInspection || existing.status !== "reserved") {
    let extensionUpdated = false;
    let extensionDetected = false;
    if (existing.status === "active" && returnChangedInWp && !datesEdited) {
      // Flujo real más común: la extensión se carga primero en VikRentCar.
      // Traemos la fecha sola (el sync nunca toca `pricing`), pero si es una
      // extensión real (fecha posterior) dejamos un registro con el cargo
      // pendiente — sin esto, el saldo/semáforo de pago queda mal hasta que
      // alguien se acuerde de cargarlo a mano (ver `completeExtensionCharge`).
      // Si la fecha se acorta o corrige, no hay cargo que registrar.
      const extraDays = extensionExtraDays(existing.endAt, endAt);
      extensionDetected = extraDays > 0;
      await prisma.$transaction(async (tx) => {
        await tx.rental.update({ where: { id: existing.id }, data: { endAt } });
        if (extraDays > 0) {
          await tx.rentalExtension.create({
            data: {
              rentalId: existing.id,
              previousEndAt: existing.endAt,
              newEndAt: endAt,
              extraDays,
              amount: null,
              createdByName: AUTO_IMPORT_CREATOR_LABEL,
            },
          });
          await autoUnverifyRental(tx, existing.id, "Se extendió el alquiler en VikRentCar.");
        }
      });
      extensionUpdated = true;
    }

    // El lugar de devolución tampoco ocurrió todavía en una reserva ACTIVA: si
    // lo cambiaron en la web se trae (el de retiro ya pasó, no se toca). No se
    // pisa una corrección hecha a mano (`placesEditedAt`) ni se borra si el
    // plugin no manda el dato (grupo "Extras de la reserva" apagado).
    const returnPlaceChanged =
      existing.status === "active" &&
      existing.placesEditedAt == null &&
      b.returnPlace != null &&
      b.returnPlace !== existing.bookingReturnPlace;
    if (returnPlaceChanged) {
      await prisma.rental.update({ where: { id: existing.id }, data: { bookingReturnPlace: b.returnPlace } });
    }

    // Lo que tiene la web (v216): también en una reserva entregada, para que
    // Andes sepa si una extensión ya llegó a la orden de VikRentCar.
    const raw = webOrderRaw(b);
    if (webOrderRawChanged(existing, raw)) {
      await prisma.rental.update({ where: { id: existing.id }, data: raw });
    }

    const totalChanged = decimalChanged(existing.bookingTotal, b.orderTotal);
    const paidChanged = decimalChanged(existing.bookingPaid, b.paid);
    if (totalChanged || paidChanged) {
      // Con contrato cargado, el saldo sale de `pricing` (que el sync no toca):
      // el total nuevo solo llega al saldo si alguien acepta el aviso. Se registra
      // antes de mover `bookingTotal`: si la corrida se corta en el medio, la
      // siguiente vuelve a detectar el cambio y actualiza la misma fila.
      const previousTotal = existing.bookingTotal != null ? Number(existing.bookingTotal) : null;
      const track = shouldTrackTotalChange({
        status: existing.status,
        contractTotal: (existing.pricing as ContractPricing | null)?.total,
        previousTotal,
        nextTotal: b.orderTotal,
        extensionDetected,
      });
      if (track) await recordTotalChange(existing.id, previousTotal!, b.orderTotal!);

      await prisma.rental.update({
        where: { id: existing.id },
        data: { bookingTotal: b.orderTotal, bookingPaid: b.paid },
      });
      await autoUnverifyRental(prisma, existing.id, "Cambió el total o lo pagado en VikRentCar.");
    }
    await upsertWpPaymentMethodCatalog(b.paymentMethod);
    const paymentImported = await importBookingPayment(
      existing.id,
      existing.bookingPaidImportedAmount ? Number(existing.bookingPaidImportedAmount) : null,
      b.paid,
      b.paymentMethod,
      b.wpBookingId,
      clientName,
    );
    return extensionUpdated || returnPlaceChanged || totalChanged || paidChanged || paymentImported
      ? "updated"
      : "skipped";
  }

  // Si el empleado (o el cliente, desde la pantalla de firma) ya editó los
  // datos del cliente, el sync no los pisa (VikRentCar deja de ser la verdad
  // de esos campos para esta reserva). El vehículo va aparte, más abajo.
  const edited = existing.clientEditedAt != null;
  const clientData = edited
    ? {}
    : {
        clientName,
        clientEmail: b.clientEmail,
        clientPhone: b.clientPhone,
        clientDocNumber: b.clientDocNumber,
      };
  // Tampoco pisamos la hora de retiro/devolución ni el lugar si el empleado
  // ya los corrigió a mano (ver `updateRentalSchedule`) — mismo patrón de
  // `datesEditedAt`/`placesEditedAt` que `clientEditedAt`. `datesEdited` ya
  // se calculó arriba (se reusa también para la extensión en reservas `active`).
  const datesData = datesEdited ? {} : { startAt, endAt };
  const range = datesEdited ? { startAt: existing.startAt, endAt: existing.endAt } : { startAt, endAt };
  // El vehículo no se pisa si un empleado lo eligió a mano (`vehicleEditedAt`;
  // v187: antes lo congelaba cualquier edición de los datos del cliente). Una
  // unidad concreta de la web manda, salvo que en Andes ya esté ocupada por
  // algo que no se puede mover (v158: ahí se elige otra libre). Sin unidad de
  // la web, el sync elige una libre o revisa la que eligió antes (v133); nunca
  // saca una asignación de la web ni de un empleado.
  const vehicleLocked = existing.vehicleEditedAt != null;
  const current = { rentalId: existing.id, vehicleId: existing.vehicleId, autoAssigned: existing.vehicleAutoAssigned };
  let target: UnitTarget | null = null; // null = no tocar el vehículo
  if (!vehicleLocked && vehicleId != null) {
    target = await resolveWebUnit(vehicleId, b.idcar, current, range);
  } else if (!vehicleLocked) {
    target = await planAutoAssignment(current, b.idcar, range);
  }
  const vehicleData = target ? { vehicleId: target.vehicleId, vehicleAutoAssigned: target.autoAssigned } : {};
  const takesWebUnit = vehicleId != null && target?.vehicleId === vehicleId;
  const placesEdited = existing.placesEditedAt != null;
  const { bookingPickupPlace: _pickupPlace, bookingReturnPlace: _returnPlace, ...bookingRest } = booking;
  const placesData = placesEdited ? {} : { bookingPickupPlace: _pickupPlace, bookingReturnPlace: _returnPlace };
  // Ídem la "Info de la reserva" (custdata), si se editó a mano en Andes
  // (ver `updateBookingNote`).
  const { bookingNote: _bookingNote, ...bookingFields } = bookingRest;
  const noteData = existing.bookingNoteEditedAt != null ? {} : { bookingNote: _bookingNote };

  // Precio editado en Andes antes de la entrega (v229): el saldo sale del
  // contrato, así que un total nuevo de la web queda como aviso (igual que en
  // una entregada). Antes de mover `bookingTotal`, como arriba.
  const previousTotal = existing.bookingTotal != null ? Number(existing.bookingTotal) : null;
  if (
    shouldTrackTotalChange({
      status: existing.status,
      contractTotal: (existing.pricing as ContractPricing | null)?.total,
      previousTotal,
      nextTotal: b.orderTotal,
      extensionDetected: false,
    })
  ) {
    await recordTotalChange(existing.id, previousTotal!, b.orderTotal!);
  }

  await prisma.rental.update({
    where: { id: existing.id },
    data: {
      language,
      ...datesData,
      ...vehicleData,
      ...clientData,
      ...bookingFields,
      ...noteData,
      ...placesData,
    },
  });
  if (target) {
    await logSyncAssignment(
      existing.id,
      vehicleId,
      { vehicleId: existing.vehicleId, autoAssigned: existing.vehicleAutoAssigned },
      target,
    );
  }
  if (takesWebUnit && vehicleId != null) await relocateClashingAutoAssignments(vehicleId, range, existing.id);
  // Si VikRentCar cambió el total o lo pagado, una verificación previa ya no
  // describe la reserva (ver `autoUnverifyRental`).
  if (decimalChanged(existing.bookingTotal, b.orderTotal) || decimalChanged(existing.bookingPaid, b.paid)) {
    await autoUnverifyRental(prisma, existing.id, "Cambió el total o lo pagado en VikRentCar.");
  }
  await upsertWpPaymentMethodCatalog(b.paymentMethod);
  await importBookingPayment(
    existing.id,
    existing.bookingPaidImportedAmount ? Number(existing.bookingPaidImportedAmount) : null,
    b.paid,
    b.paymentMethod,
    b.wpBookingId,
    clientName,
  );
  return "updated";
}

/**
 * Deja un solo aviso pendiente por reserva: si el total vuelve a cambiar antes
 * de que alguien decida, se actualiza el mismo, comparando siempre contra el
 * total original. Si volvió a ese valor (oficina → aeropuerto → oficina), ya no
 * hay nada que decidir y el aviso se borra.
 */
async function recordTotalChange(rentalId: string, previousTotal: number, newTotal: number): Promise<void> {
  const pending = await prisma.rentalTotalChange.findFirst({ where: { rentalId, status: "pending" } });
  if (!pending) {
    await prisma.rentalTotalChange.create({ data: { rentalId, previousTotal, newTotal } });
    return;
  }
  if (totalDifference(Number(pending.previousTotal), newTotal) === 0) {
    await prisma.rentalTotalChange.delete({ where: { id: pending.id } });
    return;
  }
  await prisma.rentalTotalChange.update({ where: { id: pending.id }, data: { newTotal } });
}

/**
 * Registra en el catálogo (`WpPaymentMethod`) un nombre de método de pago
 * visto en una reserva. Idempotente. Si el nombre es viejo (el método se
 * renombró en VikRentCar), `syncWpPaymentGateways` lo marca inactivo al final
 * de la misma corrida.
 */
async function upsertWpPaymentMethodCatalog(name: string | null): Promise<void> {
  if (!name) return;
  await prisma.wpPaymentMethod.upsert({
    where: { name },
    create: { name },
    update: {},
  });
}

/**
 * Si el nombre de VikRentCar está mapeado a exactamente UN medio de pago de
 * Andes, se puede confirmar solo; con 0 o 2+ opciones queda "sin confirmar"
 * (alguien tiene que elegir a mano, ver `confirmCashMovementPaymentMethod`).
 */
async function resolveWpPaymentMethod(
  name: string | null,
): Promise<{ id: string; name: string; adjustmentPercent: number | null } | null> {
  if (!name) return null;
  const wp = await prisma.wpPaymentMethod.findUnique({
    where: { name },
    include: { paymentMethods: { select: { id: true, name: true, adjustmentPercent: true } } },
  });
  if (wp?.paymentMethods.length === 1) {
    const m = wp.paymentMethods[0];
    return { id: m.id, name: m.name, adjustmentPercent: m.adjustmentPercent != null ? Number(m.adjustmentPercent) : null };
  }
  return null;
}

/**
 * Importa a Caja lo que se cobró de una reserva en VikRentCar (`totpaid`),
 * como ingreso — solo la DIFERENCIA respecto de lo ya importado en una corrida
 * anterior (`bookingPaidImportedAmount`), para no duplicar si el monto sigue
 * creciendo entre syncs. Agrega la línea a `rental.pricing.payments` (mismo
 * lugar que "Agregar pago") para que el wizard de entrega ya la vea cargada.
 * Si el medio de pago no se puede resolver (ver `resolveWpPaymentMethod`), el
 * movimiento queda marcado `needsConfirmation` para que cualquier usuario lo
 * confirme desde Caja.
 */
export async function importBookingPayment(
  rentalId: string,
  priorImported: number | null,
  newPaid: number | null,
  wpPaymentMethodName: string | null,
  wpBookingId: number | null,
  clientName: string,
): Promise<boolean> {
  const prior = priorImported ?? 0;
  const target = newPaid ?? 0;
  const delta = roundMoney(target - prior);
  if (delta <= 0.01) return false;

  const resolved = await resolveWpPaymentMethod(wpPaymentMethodName);
  const methodName =
    resolved?.name ??
    (wpPaymentMethodName ? `${wpPaymentMethodName} (VikRentCar, sin confirmar)` : "Sin confirmar (VikRentCar)");
  const needsConfirmation = resolved == null;

  await prisma.$transaction(async (tx) => {
    const movement = await tx.cashMovement.create({
      data: {
        type: "income",
        description: `Seña — reserva VikRentCar${wpBookingId ? ` #${wpBookingId}` : ""} (${clientName})`,
        amount: delta,
        paymentMethodId: resolved?.id ?? null,
        paymentMethodName: methodName,
        needsConfirmation,
        rentalId,
      },
    });

    // Comisión automática del medio de pago, si ya está resuelto (si no, se
    // genera cuando alguien confirme el medio — ver `confirmCashMovementPaymentMethod`).
    if (!needsConfirmation) await syncCommission(tx, movement.id, { id: null, name: null });
    await syncAutoInvoice(tx, movement.id);

    const rental = await tx.rental.findUnique({ where: { id: rentalId }, select: { pricing: true } });
    const pricing = (rental?.pricing ?? {}) as ContractPricing;
    // `delta` es lo realmente cobrado (adjustedAmount, ya reflejado en el
    // CashMovement de arriba). Si el medio resuelto tiene % (ej. recargo de
    // tarjeta), la base se calcula hacia atrás — es lo que cuenta para
    // "Paga"/Saldo, ver `RentalPayment` en contract.ts. Sin medio resuelto
    // (needsConfirmation) no hay % que aplicar todavía: base = delta, y se
    // recalcula cuando alguien confirme el medio real (ver
    // `confirmCashMovementPaymentMethod`).
    const pct = resolved?.adjustmentPercent ?? null;
    const amount = pct ? roundMoney(delta / (1 + pct / 100)) : delta;
    const payment: RentalPayment = {
      methodId: resolved?.id,
      methodName,
      adjustmentPercent: pct ?? undefined,
      amount,
      adjustedAmount: delta,
      cashMovementId: movement.id,
      unconfirmed: needsConfirmation,
    };
    // Reserva en dólares (v277): la seña vale en dólares al dólar de precios de hoy.
    const line = isUsdPricing(pricing) ? stampUsdValue(payment, (await getPricingFx()).rate) : payment;
    const nextPricing = withPaymentLines(pricing, [...(pricing.payments ?? []), line]);

    await tx.rental.update({
      where: { id: rentalId },
      data: { pricing: nextPricing, bookingPaidImportedAmount: target },
    });
    await autoUnverifyRental(tx, rentalId, "Entró una seña nueva desde VikRentCar.");
  });
  return true;
}

/** Fechas, modelo y unidad de la orden tal como están en la web (v216). */
function webOrderRaw(b: RawBooking) {
  return {
    bookingStartAt: vikRentCarUnixToUtc(b.startUnix),
    bookingEndAt: vikRentCarUnixToUtc(b.endUnix),
    bookingWpCarId: b.idcar,
    bookingCarIndex: b.carindex,
  };
}

function webOrderRawChanged(
  existing: { bookingStartAt: Date | null; bookingEndAt: Date | null; bookingWpCarId: number | null; bookingCarIndex: number | null },
  raw: ReturnType<typeof webOrderRaw>,
): boolean {
  return (
    existing.bookingStartAt?.getTime() !== raw.bookingStartAt.getTime() ||
    existing.bookingEndAt?.getTime() !== raw.bookingEndAt.getTime() ||
    existing.bookingWpCarId !== raw.bookingWpCarId ||
    existing.bookingCarIndex !== raw.bookingCarIndex
  );
}

/**
 * Datos económicos de la orden (referencia para precargar/confirmar las
 * condiciones). NO son pricing del contrato: eso lo carga el empleado y el sync
 * nunca lo pisa. Ver docs/wordpress-mapping.md.
 */
function bookingFacts(b: RawBooking, optionals: RawOptional[] = []) {
  const perDay =
    b.carCost != null && b.days && b.days > 0
      ? Math.round((b.carCost / b.days) * 100) / 100
      : null;
  // Opcionales: packs de km → accesorios (desc + importe), mejora de seguro → flag.
  const opt = resolveOptionals(b.optionals, optionals, b.days, b.carCost);
  return {
    // `standby` entra sin confirmar (naranja); `confirmed` confirmada. Si el dueño
    // confirma en VikRentCar, el próximo sync la actualiza a true.
    bookingConfirmed: b.status === "confirmed",
    // Cuándo se cargó la reserva en VikRentCar (hora real de Mendoza, no cruda:
    // se muestra al empleado, a diferencia de otros usos de `ts` referenciales).
    bookingCreatedAt: b.createdUnix != null ? vikRentCarUnixToUtc(b.createdUnix) : null,
    bookingDays: b.days,
    ...webOrderRaw(b),
    bookingTotal: b.orderTotal,
    bookingPaid: b.paid,
    bookingNote: b.custData,
    bookingPricePerDay: perDay,
    bookingModel: b.carName,
    bookingPickupPlace: b.pickupPlace,
    bookingReturnPlace: b.returnPlace,
    bookingAccessories: opt.accessoriesDesc,
    bookingAccessoriesAmount: opt.accessoriesAmount,
    bookingInsuranceUpgrade: opt.insuranceUpgrade,
    bookingKmPacks: opt.kmPacks,
    bookingKmPackPrice: opt.kmPackPrice,
    bookingPaymentMethod: b.paymentMethod,
    bookingCouponCode: b.couponCode,
    // Comprobantes subidos en la web (v177). Sin dato de la fuente, no se toca.
    ...(b.receipts != null ? { bookingReceipts: toBookingReceipts(b.receipts) } : {}),
  };
}

/**
 * Mapea (idcar, carindex) → vehicle.id. `carindex` NULL → sin unidad asignada.
 * Excluye archivados: son de baja operativa (el dueño ya no los tiene en la
 * calle) y no deberían recibir asignaciones nuevas del sync.
 */
async function resolveVehicleId(
  idcar: number | null,
  carindex: number | null,
): Promise<string | null> {
  if (idcar == null || carindex == null) return null;
  const v = await prisma.vehicle.findFirst({
    where: { wpCarId: idcar, wpCarIndex: carindex, archivedAt: null },
    select: { id: true },
  });
  return v?.id ?? null;
}

/**
 * Deja en el historial de la reserva (v187) el cambio de unidad que hizo el
 * sync, con el motivo. `webUnitId` es la unidad que mandó la web, si mandó.
 */
async function logSyncAssignment(
  rentalId: string,
  webUnitId: string | null,
  previous: { vehicleId: string | null; autoAssigned: boolean },
  target: UnitTarget,
): Promise<void> {
  const previousVehicleId = previous.vehicleId;
  if (target.vehicleId === previousVehicleId) return;
  const webUnitTaken = webUnitId != null && target.vehicleId === webUnitId;
  const webUnitLabel =
    webUnitId != null && !webUnitTaken
      ? await vehicleLabels([webUnitId]).then((m) => m.get(webUnitId), () => null)
      : null;
  await logSyncVehicleChange({
    rentalId,
    fromVehicleId: previousVehicleId,
    toVehicleId: target.vehicleId,
    reason: syncChangeReason({
      webUnitId,
      webUnitLabel,
      previousVehicleId,
      previousAutoAssigned: previous.autoAssigned,
      target,
    }),
  });
}
