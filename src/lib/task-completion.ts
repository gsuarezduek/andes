import "server-only";
import type { Prisma, TaskRecurrence } from "@prisma/client";
import { computeNextDueDate } from "@/lib/task-recurrence";
import { displayName } from "@/lib/user-display";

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
  // `status: "pending"` en el where es el guard de idempotencia: un doble
  // submit (doble-tap, reintento, o las dos puertas de entrada disparando
  // casi a la vez) del mismo id no genera la próxima ocurrencia dos veces
  // ni resuelve la nota de origen dos veces.
  const result = await tx.task.updateMany({
    where: { id: taskId, status: "pending" },
    data: { status: "done", completedById: user.id, completedByName: displayName(user), completedAt: new Date() },
  });
  if (result.count === 0) return { resolvedNoteRentalId: null, resolvedNoteId: null, nextOccurrenceId: null };

  const task = await tx.task.findUniqueOrThrow({ where: { id: taskId } });

  // Aviso automático con una copia por admin (v211, `alertKey`): marcar hecha
  // una copia cierra las demás del mismo aviso.
  if (task.alertKey) {
    await tx.task.updateMany({
      where: { alertKey: task.alertKey, status: "pending", id: { not: task.id } },
      data: { status: "done", completedById: user.id, completedByName: displayName(user), completedAt: task.completedAt },
    });
  }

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
 * "Deshacer" de una tarea recién completada (v202): la vuelve a pendiente y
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

  await tx.task.update({
    where: { id: taskId },
    data: { status: "pending", completedById: null, completedByName: null, completedAt: null },
  });

  // Las otras copias del mismo aviso que se cerraron con esta (mismo instante y misma persona).
  if (task.alertKey) {
    await tx.task.updateMany({
      where: { alertKey: task.alertKey, status: "done", completedById: user.id, completedAt: task.completedAt },
      data: { status: "pending", completedById: null, completedByName: null, completedAt: null },
    });
  }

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
