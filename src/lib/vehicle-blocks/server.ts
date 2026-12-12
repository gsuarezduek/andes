import "server-only";
import { prisma } from "@/lib/prisma";
import { findOverlappingRental, overlapErrorMessage } from "@/lib/rental-overlap";
import { planWebBlockAction } from "./core";
import { createWebBlock, releaseWebBlock, updateWebBlock, type WebBlockResult } from "./web-client";
import type { RawBooking } from "@/lib/sync/types";

/**
 * Bloqueos de autos (v198): alta, cambios y liberación desde Andes, y su
 * publicación en la web por andes-sync. Andes manda: la web se ajusta a lo
 * que dice el bloqueo. Si la web no responde, el bloqueo queda igual en
 * Andes y se reintenta en cada corrida del sync.
 */

export type BlockInput = { vehicleId: string; startAt: Date; endAt: Date; reason: string };
export type BlockActor = { id: string; name: string };

const REASON_MAX = 300;

function validate(input: Omit<BlockInput, "vehicleId">): string | null {
  if (Number.isNaN(input.startAt.getTime()) || Number.isNaN(input.endAt.getTime())) return "Fechas inválidas.";
  if (input.endAt <= input.startAt) return "El fin del bloqueo tiene que ser después del inicio.";
  const reason = input.reason.trim();
  if (!reason) return "Escribí el motivo del bloqueo.";
  if (reason.length > REASON_MAX) return `El motivo puede tener hasta ${REASON_MAX} caracteres.`;
  return null;
}

/** Alta. Choca con reservas, pre-reservas de links y otros bloqueos del mismo auto. */
export async function createVehicleBlock(input: BlockInput, actor: BlockActor): Promise<{ id: string } | { error: string }> {
  const invalid = validate(input);
  if (invalid) return { error: invalid };
  const vehicle = await prisma.vehicle.findUnique({ where: { id: input.vehicleId }, select: { archivedAt: true } });
  if (!vehicle || vehicle.archivedAt) return { error: "El auto no existe o está archivado." };
  const clash = await findOverlappingRental(input.vehicleId, input.startAt, input.endAt);
  if (clash) return { error: overlapErrorMessage(clash) };
  const block = await prisma.vehicleBlock.create({
    data: {
      vehicleId: input.vehicleId,
      startAt: input.startAt,
      endAt: input.endAt,
      reason: input.reason.trim(),
      createdById: actor.id,
      createdByName: actor.name,
    },
    select: { id: true },
  });
  await publishVehicleBlock(block.id, actor.name);
  return block;
}

/** Nuevas fechas o motivo de un bloqueo vigente. */
export async function updateVehicleBlock(
  id: string,
  input: Omit<BlockInput, "vehicleId">,
  actor: BlockActor,
): Promise<{ ok: true } | { error: string }> {
  const invalid = validate(input);
  if (invalid) return { error: invalid };
  const block = await prisma.vehicleBlock.findUnique({ where: { id }, select: { vehicleId: true, releasedAt: true } });
  if (!block) return { error: "El bloqueo ya no existe." };
  if (block.releasedAt) return { error: "Ese bloqueo ya se liberó." };
  const clash = await findOverlappingRental(block.vehicleId, input.startAt, input.endAt, undefined, { excludeBlockId: id });
  if (clash) return { error: overlapErrorMessage(clash) };
  await prisma.vehicleBlock.update({
    where: { id },
    data: { startAt: input.startAt, endAt: input.endAt, reason: input.reason.trim(), webStatus: "pending" },
  });
  await publishVehicleBlock(id, actor.name);
  return { ok: true };
}

/** Libera el auto (no borra: queda el historial con quién y cuándo). */
export async function releaseVehicleBlock(id: string, actor: BlockActor): Promise<{ ok: true } | { error: string }> {
  const released = await prisma.vehicleBlock.updateMany({
    where: { id, releasedAt: null },
    data: { releasedAt: new Date(), releasedById: actor.id, releasedByName: actor.name, webStatus: "pending" },
  });
  if (released.count === 0) return { error: "Ese bloqueo ya se liberó o no existe." };
  await publishVehicleBlock(id, actor.name);
  return { ok: true };
}

const PUBLISH_ATTEMPTS = 3;

/**
 * Lleva a la web el estado actual del bloqueo. Si el bloqueo cambió mientras
 * se hablaba con la web (otro empleado, o el reintento del sync), vuelve a
 * publicar con lo nuevo en vez de pisarlo con un resultado viejo.
 */
export async function publishVehicleBlock(id: string, author: string | null): Promise<void> {
  for (let attempt = 0; attempt < PUBLISH_ATTEMPTS; attempt++) {
    const block = await prisma.vehicleBlock.findUnique({
      where: { id },
      include: { vehicle: { select: { ownership: true, wpCarId: true, wpCarIndex: true } } },
    });
    if (!block) return;
    const action = planWebBlockAction(block, block.vehicle, new Date());
    const seen = { id, updatedAt: block.updatedAt };

    if (action === "none" || action === "skip") {
      const webError =
        action === "none"
          ? null
          : block.vehicle.ownership !== "own" || block.vehicle.wpCarId == null
            ? "El auto no está en la web."
            : "Ya había terminado antes de publicarse.";
      await prisma.vehicleBlock.updateMany({ where: seen, data: { webStatus: "skipped", webError } });
      return;
    }

    const payload = { ref: block.id, startAt: block.startAt, endAt: block.endAt, note: block.reason, author };
    let result: WebBlockResult;
    if (action === "create") {
      result = await createWebBlock({ ...payload, idcar: block.vehicle.wpCarId!, carindex: block.vehicle.wpCarIndex });
    } else if (action === "update") {
      result = await updateWebBlock(block.wpOrderId!, payload);
      if (!result.ok && result.kind === "gone") {
        // Se canceló a mano en VikRentCar: Andes manda, se vuelve a crear.
        await prisma.vehicleBlock.update({ where: { id }, data: { wpOrderId: null, webStatus: "pending" } });
        continue;
      }
    } else {
      result = await releaseWebBlock(block.wpOrderId!, block.id, author);
      // Ya no estaba en la web: está liberado igual.
      if (!result.ok && result.kind === "gone") result = { ok: true, orderId: block.wpOrderId! };
    }

    const data = result.ok
      ? { webStatus: "synced" as const, webError: null, webSyncedAt: new Date(), wpOrderId: result.orderId }
      : { webStatus: "failed" as const, webError: result.message };
    const saved = await prisma.vehicleBlock.updateMany({ where: seen, data });
    if (saved.count === 1) return;
    // Cambió mientras tanto: guardar al menos la orden creada y volver a publicar.
    if (result.ok && action === "create") {
      await prisma.vehicleBlock.update({ where: { id }, data: { wpOrderId: result.orderId } });
    }
  }
}

/**
 * Reintento en cada corrida del sync: bloqueos con un cambio sin publicar o
 * con un error. Los terminados hace más de un día no se reintentan (la web
 * ya no los necesita), salvo una liberación pendiente.
 */
export async function retryPendingVehicleBlocks(limit = 20): Promise<{ tried: number; failed: number }> {
  const since = new Date(Date.now() - 86_400_000);
  const pending = await prisma.vehicleBlock.findMany({
    where: {
      webStatus: { in: ["pending", "failed"] },
      OR: [{ releasedAt: { not: null }, wpOrderId: { not: null } }, { releasedAt: null, endAt: { gt: since } }],
    },
    orderBy: { updatedAt: "asc" },
    take: limit,
    select: { id: true, createdByName: true, releasedByName: true },
  });
  let failed = 0;
  for (const b of pending) {
    await publishVehicleBlock(b.id, b.releasedByName ?? b.createdByName);
    const after = await prisma.vehicleBlock.findUnique({ where: { id: b.id }, select: { webStatus: true } });
    if (after?.webStatus === "failed") failed++;
  }
  return { tried: pending.length, failed };
}

/**
 * Órdenes de bloqueo que trae el sync (marcadas por andes-sync): nunca se
 * importan como reservas. Acá solo se acomoda Andes con lo que vio la web:
 * - la orden existe pero Andes no guardó su número (se cortó la respuesta
 *   del alta): se guarda;
 * - la orden se canceló a mano en VikRentCar con el bloqueo vigente en
 *   Andes: queda pendiente, y el reintento la vuelve a crear.
 */
export async function reconcileWebBlockOrders(bookings: RawBooking[]): Promise<void> {
  const marked = bookings.filter((b) => b.andesBlockId);
  if (marked.length === 0) return;
  const blocks = await prisma.vehicleBlock.findMany({
    where: { id: { in: marked.map((b) => b.andesBlockId!) } },
    select: { id: true, wpOrderId: true, releasedAt: true },
  });
  const byId = new Map(blocks.map((b) => [b.id, b]));
  for (const order of marked) {
    const block = byId.get(order.andesBlockId!);
    if (!block || block.releasedAt) continue;
    if (order.status === "confirmed" && block.wpOrderId == null) {
      await prisma.vehicleBlock.updateMany({
        where: { id: block.id, wpOrderId: null },
        data: { wpOrderId: order.wpBookingId, webStatus: "pending" },
      });
    } else if (order.status === "cancelled" && block.wpOrderId === order.wpBookingId) {
      await prisma.vehicleBlock.update({
        where: { id: block.id },
        data: { wpOrderId: null, webStatus: "pending", webError: "Se canceló en VikRentCar: se vuelve a bloquear." },
      });
    }
  }
}
