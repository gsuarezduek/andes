// Vuelve a sumar al contrato de una reserva (`rental.pricing.payments`) un
// cobro que está en Caja pero se perdió del contrato: antes de v144, un
// borrador viejo del wizard de entrega (o el botón "Quitar") sacaba una seña
// ya registrada en Caja, y ese cobro dejaba de descontar del saldo.
//
// Sin --apply solo muestra lo que haría (no escribe nada).
//
// Uso:
//   node scripts/relink-rental-payment.mjs <rentalId> <cashMovementId> [--apply]
// Contra producción:
//   DATABASE_URL=... node scripts/relink-rental-payment.mjs <rentalId> <cashMovementId> --apply
import { PrismaClient } from "@prisma/client";

const [rentalId, cashMovementId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const apply = process.argv.includes("--apply");
if (!rentalId || !cashMovementId) {
  console.error("Uso: node scripts/relink-rental-payment.mjs <rentalId> <cashMovementId> [--apply]");
  process.exit(1);
}

const prisma = new PrismaClient();
const round = (n) => Math.round(n * 100) / 100;
const fmt = (n) => (n == null ? "—" : `$${n.toLocaleString("es-AR")}`);

try {
  const rental = await prisma.rental.findUnique({ where: { id: rentalId } });
  if (!rental) throw new Error(`No existe la reserva ${rentalId}.`);
  const m = await prisma.cashMovement.findUnique({
    where: { id: cashMovementId },
    include: { paymentMethod: { select: { adjustmentPercent: true } } },
  });
  if (!m) throw new Error(`No existe el movimiento ${cashMovementId}.`);
  if (m.rentalId !== rentalId) throw new Error("El movimiento no es de esta reserva.");
  if (m.deletedAt) throw new Error("El movimiento está eliminado.");
  if (m.type !== "income") throw new Error("El movimiento no es un ingreso.");
  if (m.isGuarantee) throw new Error("El movimiento es una garantía: no va en el contrato.");
  if (m.currency !== "ars") throw new Error("El movimiento es en dólares: cargarlo a mano (necesita cotización).");

  const pricing = rental.pricing ?? {};
  const payments = pricing.payments ?? [];
  if (payments.some((p) => p.cashMovementId === m.id)) throw new Error("El movimiento ya está en el contrato.");

  // Lo cobrado es el importe de Caja; la base (lo que cuenta para "Paga")
  // se calcula hacia atrás con el % del medio, igual que el sync de señas.
  const adjustedAmount = Number(m.amount);
  const pct = m.paymentMethod?.adjustmentPercent != null ? Number(m.paymentMethod.adjustmentPercent) : null;
  const amount = pct ? round(adjustedAmount / (1 + pct / 100)) : adjustedAmount;
  const line = {
    ...(m.paymentMethodId ? { methodId: m.paymentMethodId } : {}),
    methodName: m.paymentMethodName,
    ...(pct ? { adjustmentPercent: pct } : {}),
    amount,
    adjustedAmount,
    ...(m.paymentMethodNote ? { note: m.paymentMethodNote } : {}),
    cashMovementId: m.id,
    ...(m.needsConfirmation ? { unconfirmed: true } : {}),
  };
  const nextPayments = [...payments, line];
  const paid = round(nextPayments.filter((p) => !p.isGuarantee).reduce((a, p) => a + p.amount, 0));
  const next = { ...pricing, payments: nextPayments, paid };
  if (pricing.total != null) next.balance = round(pricing.total - (pricing.sena ?? 0) - paid);

  console.log(`Reserva ${rental.clientName} (${rental.id})`);
  console.log(`Movimiento: "${m.description}" — ${m.paymentMethodName} — cobrado ${fmt(adjustedAmount)}`);
  console.log(`Línea a sumar: base ${fmt(amount)}${pct ? ` (${pct}% del medio)` : ""}`);
  console.log(`Total ${fmt(pricing.total)} · Seña ${fmt(pricing.sena)}`);
  console.log(`Paga:  ${fmt(pricing.paid)} → ${fmt(paid)}`);
  console.log(`Saldo: ${fmt(pricing.balance)} → ${fmt(next.balance)}`);

  // Saldo negativo = el cobro ya estaba contado de otra forma (típico: la
  // seña cargada en el campo "Seña" del contrato en vez de como línea de
  // pago). Sumarlo lo contaría dos veces.
  const overpaid = next.balance != null && next.balance < 0;
  if (overpaid) {
    console.log("\nEl saldo quedaría negativo: este cobro ya parece estar contado en el contrato (¿en el campo Seña?).");
  }

  if (!apply) {
    console.log("\nSimulación: no se escribió nada. Repetir con --apply para guardar.");
  } else if (overpaid) {
    throw new Error("No se guardó nada: el saldo quedaría negativo.");
  } else {
    await prisma.$transaction(async (tx) => {
      await tx.rental.update({ where: { id: rentalId }, data: { pricing: next } });
      // Cambió la plata de la reserva: si estaba verificada, deja de estarlo
      // (mismo criterio que `autoUnverifyRental`).
      const { count } = await tx.rental.updateMany({
        where: { id: rentalId, verifiedAt: { not: null } },
        data: { verifiedAt: null, verifiedById: null, verifiedByName: null },
      });
      if (count > 0) {
        await tx.rentalVerification.create({
          data: {
            rentalId,
            action: "auto_unverified",
            reason: "Se volvió a sumar al contrato un cobro de Caja que se había perdido.",
            byName: "Sistema",
          },
        });
      }
    });
    console.log("\nGuardado.");
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
