import "server-only";
import type { Prisma, TaskRecurrence, TaskStatus } from "@prisma/client";
import { computeNextDueDate } from "@/lib/task-recurrence";
import { displayName } from "@/lib/user-display";
import { isOpenTaskStatus, OPEN_TASK_WHERE } from "@/lib/task-status";

/**
 * Crea la próxima ocurrencia de una serie, clonando su plantilla vigente —
 * compartida entre `completeTaskTx` y `deleteTask` (src/app/(app)/tasks/actions.ts),
 * los dos momentos en que una ocurrencia deja de estar pendiente.
 */
export async function generateNextOccurrence(
  tx: Prisma.TransactionClient,
  recurrence: TaskRecurrence,
  fromDate: Date,
): Promise<string | null> {
  if (!recurrence.active) return null;
  const nextDueDate = computeNextDueDate(recurrence, fromDate);
  const created = await tx.task.create({
    data: {
      text: recurrence.text,
      priority: recurrence.priority,
      dueDate: nextDueDate,
      assignedToId: recurrence.assignedToId,
      assignedToName: recurrence.assignedToName,
      vehicleId: recurrence.vehicleId,
      scheduledTime: recurrence.scheduledTime,
      recurrenceId: recurrence.id,
      createdById: recurrence.createdById,
      createdByName: recurrence.createdByName,
      // Nota: una tarea recurrente vinculada a una reserva puntual no
      // traslada ese vínculo a las ocurrencias siguientes (`TaskRecurrence`
      // no tiene `rentalId`, a diferencia de `vehicleId`) — una reserva es
      // algo puntual en el tiempo, no tiene sentido que una serie repetida
      // sea "de la misma reserva" para siempre.
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Marca una tarea como hecha dentro de una transacción ya abierta —
 * idempotente (no hace nada si ya no está pendiente, mismo guard que antes
 * vivía directo en `completeTask`) — y hace lo mismo que ya hacía esa
 * acción: generar la próxima ocurrencia si la tarea es parte de una serie.
 *
 * Además (v73): si la tarea se generó sola al mencionar (@) a alguien en una
 * nota de equipo de una reserva (`sourceRentalNoteId`), resuelve también esa
 * nota — completar la tarea es, para el usuario, lo mismo que resolver la
 * nota que la generó. Se llama tanto desde `completeTask` (tasks/actions.ts)
 * como desde `resolveRentalNote` (rentals/[id]/notes-actions.ts, la otra
 * dirección: resolver la nota completa la tarea) — un solo lugar con la
 * lógica de completar, para que las dos puertas de entrada queden en sync.
 */
/** `resolvedNoteRentalId`: si completar la tarea resolvió la nota que la
 *  generó, la reserva de esa nota — para que el caller sepa qué más
 *  revalidar (el detalle de esa reserva, el listado, el Calendario: los tres
 *  muestran el contador de notas sin resolver). `null` si no aplica.
 *  `resolvedNoteId`/`nextOccurrenceId` son lo que hay que revertir si el
 *  usuario toca "Deshacer" (ver `reopenTaskTx`). */
export type CompletionResult = {
  resolvedNoteRentalId: string | null;
  resolvedNoteId: string | null;
  nextOccurrenceId: string | null;
};

export async function completeTaskTx(
  tx: Prisma.TransactionClient,
  taskId: string,
  user: { id: string; name?: string | null; email?: string | null },
): Promise<CompletionResult> {
  const none = { resolvedNoteRentalId: null, resolvedNoteId: null, nextOccurrenceId: null };
  // Se completa desde cualquier estado abierto (pendiente, en proceso o
  // bloqueada, v227) y se guarda ese estado para que «Deshacer» lo devuelva.
  // El `status` leído en el where es el guard de idempotencia: un doble
  // submit (doble-tap, reintento, o las dos puertas de entrada disparando
  // casi a la vez) del mismo id no genera la próxima ocurrencia dos veces
  // ni resuelve la nota de origen dos veces.
  const before = await tx.task.findUnique({ where: { id: taskId }, select: { status: true } });
  if (!before || !isOpenTaskStatus(before.status)) return none;
  const now = new Date();
  const authorName = displayName(user);
  const result = await tx.task.updateMany({
    where: { id: taskId, status: before.status },
    data: { status: "done", statusBeforeDone: before.status, completedById: user.id, completedByName: authorName, completedAt: now },
  });
  if (result.count === 0) return none;

  const task = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
  const closed: { id: string; from: TaskStatus }[] = [{ id: task.id, from: before.status }];

  // Aviso automático con una copia por admin (v211, `alertKey`): marcar hecha
  // una copia cierra las demás del mismo aviso.
  if (task.alertKey) {
    const siblings = await tx.task.findMany({
      where: { alertKey: task.alertKey, ...OPEN_TASK_WHERE, id: { not: task.id } },
      select: { id: true, status: true },
    });
    for (const sibling of siblings) {
      const res = await tx.task.updateMany({
        where: { id: sibling.id, status: sibling.status },
        data: { status: "done", statusBeforeDone: sibling.status, completedById: user.id, completedByName: authorName, completedAt: now },
      });
      if (res.count > 0) closed.push({ id: sibling.id, from: sibling.status });
    }
  }

  // Línea automática en el hilo de cada tarea cerrada (v227). Lleva el mismo
  // instante que `completedAt`: «Deshacer» la borra por eso.
  await tx.taskComment.createMany({
    data: closed.map((c) => ({
      taskId: c.id,
      kind: "status_change" as const,
      fromStatus: c.from,
      toStatus: "done" as const,
      authorId: user.id,
      authorName,
      createdAt: now,
    })),
  });

  let resolvedNoteRentalId: string | null = null;
  let resolvedNoteId: string | null = null;
  let nextOccurrenceId: string | null = null;

  if (task.sourceRentalNoteId) {
    const noteUpdate = await tx.rentalNote.updateMany({
      where: { id: task.sourceRentalNoteId, resolvedAt: null },
      data: {
        resolvedById: user.id,
        resolvedByName: user.name ?? user.email ?? "Desconocido",
        resolvedAt: new Date(),
      },
    });
    if (noteUpdate.count > 0) {
      const note = await tx.rentalNote.findUniqueOrThrow({
        where: { id: task.sourceRentalNoteId },
        select: { rentalId: true },
      });
      resolvedNoteRentalId = note.rentalId;
      resolvedNoteId = task.sourceRentalNoteId;
    }
  }

  if (task.recurrenceId) {
    const recurrence = await tx.taskRecurrence.findUnique({ where: { id: task.recurrenceId } });
    if (recurrence) nextOccurrenceId = await generateNextOccurrence(tx, recurrence, task.dueDate ?? new Date());
  }

  return { resolvedNoteRentalId, resolvedNoteId, nextOccurrenceId };
}

/** Cuánto dura la posibilidad de deshacer un "Hecha" (el botón se ve 5 s;
 *  el margen del servidor es más amplio por si la red tarda). */
export const REOPEN_WINDOW_MS = 10 * 60 * 1000;

/**
 * "Deshacer" de una tarea recién completada (v202): la vuelve al estado que
 * tenía (pendiente, en proceso o bloqueada, v227) y
 * revierte lo que hizo `completeTaskTx` — borra la próxima ocurrencia de la
 * serie (solo si sigue pendiente, nadie la tocó) y reabre la nota de equipo
 * que se había resuelto con ella. Solo quien la completó, dentro de
 * `REOPEN_WINDOW_MS`. Los ids a revertir vienen del cliente (el resultado de
 * `completeTaskTx`), así que se validan contra la propia tarea.
 */
export async function reopenTaskTx(
  tx: Prisma.TransactionClient,
  taskId: string,
  user: { id: string },
  undo: { resolvedNoteId: string | null; nextOccurrenceId: string | null },
  now = new Date(),
): Promise<{ error?: string; resolvedNoteRentalId: string | null }> {
  const task = await tx.task.findUnique({ where: { id: taskId } });
  if (!task || task.status !== "done") return { error: "La tarea ya no está hecha.", resolvedNoteRentalId: null };
  if (task.completedById !== user.id) {
    return { error: "Solo quien la marcó como hecha puede deshacerlo.", resolvedNoteRentalId: null };
  }
  if (!task.completedAt || now.getTime() - task.completedAt.getTime() > REOPEN_WINDOW_MS) {
    return { error: "Pasó demasiado tiempo para deshacerlo.", resolvedNoteRentalId: null };
  }

  // Vuelve al estado que tenía antes de terminarla (v227).
  await tx.task.update({
    where: { id: taskId },
    data: { status: task.statusBeforeDone ?? "pending", statusBeforeDone: null, completedById: null, completedByName: null, completedAt: null },
  });
  const reopenedIds = [task.id];

  // Las otras copias del mismo aviso que se cerraron con esta (mismo instante y misma persona).
  if (task.alertKey) {
    const siblings = await tx.task.findMany({
      where: { alertKey: task.alertKey, status: "done", completedById: user.id, completedAt: task.completedAt, id: { not: task.id } },
      select: { id: true, statusBeforeDone: true },
    });
    for (const sibling of siblings) {
      await tx.task.update({
        where: { id: sibling.id },
        data: { status: sibling.statusBeforeDone ?? "pending", statusBeforeDone: null, completedById: null, completedByName: null, completedAt: null },
      });
      reopenedIds.push(sibling.id);
    }
  }

  // Lo deshecho no queda en el hilo: se borra la línea de «terminada».
  await tx.taskComment.deleteMany({
    where: { taskId: { in: reopenedIds }, kind: "status_change", toStatus: "done", createdAt: task.completedAt },
  });

  if (undo.nextOccurrenceId && task.recurrenceId) {
    await tx.task.deleteMany({
      where: { id: undo.nextOccurrenceId, recurrenceId: task.recurrenceId, status: "pending" },
    });
  }

  let resolvedNoteRentalId: string | null = null;
  if (undo.resolvedNoteId && undo.resolvedNoteId === task.sourceRentalNoteId) {
    const reopened = await tx.rentalNote.updateMany({
      where: { id: undo.resolvedNoteId, resolvedById: user.id },
      data: { resolvedById: null, resolvedByName: null, resolvedAt: null },
    });
    if (reopened.count > 0) {
      const note = await tx.rentalNote.findUniqueOrThrow({ where: { id: undo.resolvedNoteId }, select: { rentalId: true } });
      resolvedNoteRentalId = note.rentalId;
    }
  }
  return { resolvedNoteRentalId };
}
