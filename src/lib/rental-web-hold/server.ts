import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { vikRentCarUnixToUtc } from "@/lib/datetime";
import { createWebBlock, releaseWebBlock, updateWebBlock, type WebBlockResult } from "@/lib/vehicle-blocks/web-client";
import { publishWebOrderEdit } from "@/lib/web-order-edit/server";
import type { RawBooking } from "@/lib/sync/types";
import { holdOrderNote, planRentalWebHold } from "./core";

/**
 * Reservas manuales en la web (v201): la reserva cargada en Andes ocupa su
 * auto en VikRentCar por andes-sync (el mismo alta que los bloqueos, v198),
 * así ya no hace falta cargarla a mano en la web y fusionar el duplicado.
 *
 * Andes manda: `publishRentalWebHold` compara la reserva con lo que tiene la
 * web y crea, mueve, actualiza o libera la orden. Se llama después de cada
 * cambio de la reserva (sin hacer esperar al empleado) y en cada corrida del
 * sync, que además atrapa cualquier cambio hecho desde otro lugar.
 */

const PUBLISH_ATTEMPTS = 3;

/** La web ya no tiene ninguna orden de esta reserva. */
const cleared = {
  wpOrderId: null,
  publishedCarId: null,
  publishedCarIndex: null,
  publishedStartAt: null,
  publishedEndAt: null,
};

const holdInclude = {
  rental: {
    select: {
      status: true,
      startAt: true,
      endAt: true,
      wpBookingId: true,
      clientName: true,
      vehicle: { select: { ownership: true, wpCarId: true, wpCarIndex: true } },
    },
  },
} as const;

/** Lleva a la web la reserva tal como está ahora. Nunca tira. */
export async function publishRentalWebHold(
  holdId: string,
  author: string | null,
  opts: { refreshName?: boolean } = {},
): Promise<void> {
  for (let attempt = 0; attempt < PUBLISH_ATTEMPTS; attempt++) {
    const hold = await prisma.rentalWebHold.findUnique({ where: { id: holdId }, include: holdInclude });
    if (!hold) return;
    const plan = planRentalWebHold(hold.rental, hold, new Date());
    const seen = { id: holdId, updatedAt: hold.updatedAt };

    if (plan.action === "none") {
      // Cambió solo el nombre del cliente: fechas y auto ya están, pero la
      // orden lo muestra en VikRentCar. Se reenvía la misma orden con el
      // nombre nuevo (`kind` + `name`, si no el plugin la deja como BLOQUEO).
      if (opts.refreshName && hold.rental && hold.wpOrderId != null && hold.publishedStartAt && hold.publishedEndAt) {
        const res = await updateWebBlock(hold.wpOrderId, {
          ref: hold.id,
          startAt: hold.publishedStartAt,
          endAt: hold.publishedEndAt,
          note: holdOrderNote(hold.rental.clientName),
          author,
          rental: { clientName: hold.rental.clientName },
        });
        if (!res.ok && res.kind === "gone") {
          // Se canceló a mano en VikRentCar: la próxima vuelta la vuelve a crear.
          await prisma.rentalWebHold.update({ where: { id: holdId }, data: { ...cleared, webStatus: "pending" } });
          opts = {};
          continue;
        }
        if (!res.ok) console.error("rental web hold rename failed", holdId, res.message);
      }
      if (hold.webStatus !== "synced" && hold.wpOrderId != null) {
        await prisma.rentalWebHold.updateMany({ where: seen, data: { webStatus: "synced", webError: null } });
      }
      return;
    }
    if (plan.action === "skip") {
      if (hold.webStatus !== "skipped" || hold.webError !== plan.reason) {
        await prisma.rentalWebHold.updateMany({ where: seen, data: { webStatus: "skipped", webError: plan.reason } });
      }
      return;
    }

    const clientName = hold.rental?.clientName ?? "";
    const released = async (): Promise<WebBlockResult> => {
      const res = await releaseWebBlock(hold.wpOrderId!, hold.id, author);
      // Ya no estaba en la web: está liberada igual.
      return !res.ok && res.kind === "gone" ? { ok: true, orderId: hold.wpOrderId! } : res;
    };

    if (plan.action === "release") {
      const res = await released();
      const data = res.ok
        ? { webStatus: "synced" as const, webError: plan.reason, webSyncedAt: new Date(), ...cleared }
        : { webStatus: "failed" as const, webError: res.message };
      const saved = await prisma.rentalWebHold.updateMany({ where: seen, data });
      if (saved.count === 1) return;
      if (res.ok) await prisma.rentalWebHold.update({ where: { id: holdId }, data: cleared });
      continue;
    }

    if (plan.action === "move") {
      // Primero se libera la vieja: si no, la web podría ver la unidad nueva
      // ocupada por esta misma reserva (mismo modelo, otra unidad).
      const res = await released();
      if (!res.ok) {
        await prisma.rentalWebHold.updateMany({ where: seen, data: { webStatus: "failed", webError: res.message } });
        return;
      }
      await prisma.rentalWebHold.update({ where: { id: holdId }, data: cleared });
      continue;
    }

    const payload = {
      ref: hold.id,
      startAt: plan.startAt,
      endAt: plan.endAt,
      note: holdOrderNote(clientName),
      author,
      rental: { clientName },
    };
    let result: WebBlockResult;
    if (plan.action === "create") {
      result = await createWebBlock({ ...payload, idcar: plan.idcar, carindex: plan.carindex });
    } else {
      result = await updateWebBlock(hold.wpOrderId!, payload);
      if (!result.ok && result.kind === "gone") {
        // Se canceló a mano en VikRentCar: Andes manda, se vuelve a crear.
        await prisma.rentalWebHold.update({ where: { id: holdId }, data: { ...cleared, webStatus: "pending" } });
        continue;
      }
    }

    const published = {
      publishedCarId: plan.idcar,
      publishedCarIndex: plan.carindex,
      publishedStartAt: plan.startAt,
      publishedEndAt: plan.endAt,
    };
    const data = result.ok
      ? { webStatus: "synced" as const, webError: null, webSyncedAt: new Date(), wpOrderId: result.orderId, ...published }
      : { webStatus: "failed" as const, webError: result.message };
    const saved = await prisma.rentalWebHold.updateMany({ where: seen, data });
    if (saved.count === 1) return;
    // Cambió mientras tanto: guardar al menos lo que quedó en la web y volver a mirar.
    if (result.ok) {
      await prisma.rentalWebHold.update({ where: { id: holdId }, data: { wpOrderId: result.orderId, ...published } });
    }
  }
}

/**
 * Después de un cambio en la reserva: publica cuando termina la respuesta al
 * empleado (nunca lo hace esperar a la web). Una reserva manual publicada
 * actualiza su ocupación (v201); una de la web, su orden de VikRentCar (v216).
 */
export function scheduleRentalWebHold(
  rentalId: string,
  author: string | null,
  opts: { refreshName?: boolean } = {},
): void {
  after(async () => {
    try {
      const hold = await prisma.rentalWebHold.findUnique({ where: { rentalId }, select: { id: true } });
      if (hold) await publishRentalWebHold(hold.id, author, opts);
      // Reserva de la web (v216): su orden de VikRentCar toma los cambios de Andes.
      else await publishWebOrderEdit(rentalId, author);
    } catch (e) {
      console.error("rental web hold publish failed", rentalId, e);
    }
  });
}

/** Para un borrado: el id de la publicación hay que leerlo antes de borrar la reserva. */
export function scheduleWebHoldById(holdId: string | null | undefined, author: string | null): void {
  if (!holdId) return;
  after(async () => {
    try {
      await publishRentalWebHold(holdId, author);
    } catch (e) {
      console.error("rental web hold publish failed", holdId, e);
    }
  });
}

/**
 * Publica en la web una reserva manual cargada antes de v201 (botón de la
 * reserva). Las nuevas ya nacen publicadas.
 */
export async function enableRentalWebHold(rentalId: string, author: string | null): Promise<{ error?: string }> {
  const rental = await prisma.rental.findUnique({ where: { id: rentalId }, select: { origin: true, wpBookingId: true } });
  if (!rental) return { error: "La reserva ya no existe." };
  if (rental.origin !== "manual" || rental.wpBookingId != null) {
    return { error: "Esta reserva ya viene de la web: tiene su propia orden en VikRentCar." };
  }
  const hold = await prisma.rentalWebHold.upsert({
    where: { rentalId },
    create: { rentalId },
    update: { webStatus: "pending" },
    select: { id: true },
  });
  await publishRentalWebHold(hold.id, author);
  return {};
}

/** Reintento manual desde la reserva. */
export async function retryRentalWebHold(rentalId: string, author: string | null): Promise<void> {
  const hold = await prisma.rentalWebHold.findUnique({ where: { rentalId }, select: { id: true } });
  if (hold) await publishRentalWebHold(hold.id, author);
}

/**
 * Cada corrida del sync: vuelve a mirar todas las publicaciones que todavía
 * importan (reserva sin terminar, o borrada/cancelada con la orden puesta) y
 * corrige las que no coinciden con la reserva. Sin cambios, no llama a la web.
 */
export async function syncRentalWebHolds(limit = 40): Promise<{ tried: number; failed: number }> {
  const since = new Date(Date.now() - 86_400_000);
  const holds = await prisma.rentalWebHold.findMany({
    where: {
      OR: [
        { wpOrderId: { not: null }, OR: [{ rentalId: null }, { rental: { status: "cancelled" } }, { rental: { wpBookingId: { not: null } } }] },
        { rental: { endAt: { gt: since } } },
      ],
    },
    include: holdInclude,
    orderBy: { updatedAt: "asc" },
  });
  const now = new Date();
  const todo = holds
    .filter((h) => {
      const plan = planRentalWebHold(h.rental, h, now);
      if (plan.action === "none") return h.webStatus !== "synced" && h.wpOrderId != null;
      if (plan.action === "skip") return h.webStatus !== "skipped" || h.webError !== plan.reason;
      return true;
    })
    .slice(0, limit);
  let failed = 0;
  for (const h of todo) {
    await publishRentalWebHold(h.id, null);
    const latest = await prisma.rentalWebHold.findUnique({ where: { id: h.id }, select: { webStatus: true } });
    if (latest?.webStatus === "failed") failed++;
  }
  return { tried: todo.length, failed };
}

/**
 * Órdenes marcadas que trae el sync y son de reservas manuales (las de
 * bloqueos las mira `reconcileWebBlockOrders`). Nunca se importan como
 * reservas. Acá solo se acomoda Andes con lo que vio la web:
 * - existe la orden pero Andes no guardó su número (se cortó la respuesta
 *   del alta): se guarda, con lo que tiene la web;
 * - se canceló a mano en VikRentCar: se olvida, y `syncRentalWebHolds` la
 *   vuelve a crear si la reserva sigue vigente.
 */
export async function reconcileRentalHoldOrders(bookings: RawBooking[]): Promise<void> {
  const marked = bookings.filter((b) => b.andesBlockId);
  if (marked.length === 0) return;
  const holds = await prisma.rentalWebHold.findMany({
    where: { id: { in: marked.map((b) => b.andesBlockId!) } },
    select: { id: true, wpOrderId: true },
  });
  const byId = new Map(holds.map((h) => [h.id, h]));
  for (const order of marked) {
    const hold = byId.get(order.andesBlockId!);
    if (!hold) continue;
    if (order.status === "confirmed" && hold.wpOrderId == null && order.idcar != null) {
      await prisma.rentalWebHold.updateMany({
        where: { id: hold.id, wpOrderId: null },
        data: {
          wpOrderId: order.wpBookingId,
          publishedCarId: order.idcar,
          publishedCarIndex: order.carindex,
          publishedStartAt: vikRentCarUnixToUtc(order.startUnix),
          publishedEndAt: vikRentCarUnixToUtc(order.endUnix),
          webStatus: "pending",
        },
      });
    } else if (order.status === "cancelled" && hold.wpOrderId === order.wpBookingId) {
      await prisma.rentalWebHold.update({
        where: { id: hold.id },
        data: { ...cleared, webStatus: "pending", webError: "Se canceló en VikRentCar: se vuelve a bloquear." },
      });
    }
  }
}
