import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { displayName } from "@/lib/user-display";
import { commentNoticeRecipients, TASK_COMMENT_MAX, validateStatusChange } from "@/lib/task-status";

/**
 * Estados y devoluciones de una tarea (v227). El hilo (`TaskComment`) mezcla
 * las devoluciones escritas a mano y una línea automática por cada cambio de
 * estado. Una devolución (o el motivo de un bloqueo) deja un aviso sin leer
 * (`TaskCommentNotice`) al creador y al asignado, menos a quien la escribió.
 */

type Actor = { id: string; name?: string | null; email?: string | null };

async function notify(tx: Prisma.TransactionClient, task: { id: string; createdById: string | null; assignedToId: string | null }, authorId: string) {
  const recipients = commentNoticeRecipients(task, authorId);
  if (recipients.length === 0) return;
  await tx.taskCommentNotice.createMany({
    data: recipients.map((userId) => ({ taskId: task.id, userId })),
    skipDuplicates: true,
  });
}

/**
 * Pendiente / En proceso / Bloqueada (cualquier usuario, decisión del dueño).
 * Terminar va por `completeTaskTx`; bloqueada exige un motivo, que queda en
 * el hilo como devolución.
 */
export async function changeTaskStatusTx(
  tx: Prisma.TransactionClient,
  taskId: string,
  to: string,
  reason: string,
  user: Actor,
): Promise<{ error?: string }> {
  const task = await tx.task.findUnique({
    where: { id: taskId },
    select: { id: true, status: true, createdById: true, assignedToId: true },
  });
  if (!task) return { error: "La tarea ya no existe." };
  const check = validateStatusChange(task.status, to, reason);
  if (!check.ok) return { error: check.error };

  // `status` del where: si otro la cambió (o la terminó) en el medio, no se pisa.
  const updated = await tx.task.updateMany({ where: { id: taskId, status: task.status }, data: { status: check.to } });
  if (updated.count === 0) return { error: "Alguien cambió la tarea recién. Volvé a intentar." };

  await tx.taskComment.create({
    data: {
      taskId,
      kind: "status_change",
      fromStatus: task.status,
      toStatus: check.to,
      text: check.reason,
      authorId: user.id,
      authorName: displayName(user),
    },
  });
  if (check.reason) await notify(tx, task, user.id);
  return {};
}

/** Devolución escrita a mano: se puede dejar en cualquier tarea, también en una terminada. */
export async function addTaskCommentTx(
  tx: Prisma.TransactionClient,
  taskId: string,
  text: string,
  user: Actor,
): Promise<{ error?: string }> {
  const trimmed = text.trim();
  if (!trimmed) return { error: "Escribí la devolución." };
  if (trimmed.length > TASK_COMMENT_MAX) return { error: "La devolución es demasiado larga." };
  const task = await tx.task.findUnique({ where: { id: taskId }, select: { id: true, createdById: true, assignedToId: true } });
  if (!task) return { error: "La tarea ya no existe." };

  await tx.taskComment.create({
    data: { taskId, kind: "comment", text: trimmed, authorId: user.id, authorName: displayName(user) },
  });
  await notify(tx, task, user.id);
  return {};
}

/** Al abrir la tarea, sus devoluciones dejan de contar como nuevas para esa persona. */
export async function markTaskNoticesRead(taskId: string, userId: string): Promise<number> {
  const res = await prisma.taskCommentNotice.deleteMany({ where: { taskId, userId } });
  return res.count;
}

/** Ids de las tareas con devoluciones nuevas para esta persona. */
export async function getUnreadTaskIds(userId: string): Promise<string[]> {
  const rows = await prisma.taskCommentNotice.findMany({ where: { userId }, select: { taskId: true } });
  return rows.map((r) => r.taskId);
}
