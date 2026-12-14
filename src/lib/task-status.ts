import type { TaskStatus } from "@prisma/client";

/**
 * Estados de una tarea (v227). Pendiente, en proceso y bloqueada son
 * "abiertas": cuentan igual en todos los listados, contadores, avisos y la
 * API. Solo «terminada» (`done`) la saca de pendientes. Módulo puro: lo usan
 * el servidor y el cliente.
 */
export const OPEN_TASK_STATUSES = ["pending", "in_progress", "blocked"] as const satisfies readonly TaskStatus[];

export type OpenTaskStatus = (typeof OPEN_TASK_STATUSES)[number];

/** `where` de Prisma para las tareas abiertas. */
export const OPEN_TASK_WHERE = { status: { in: [...OPEN_TASK_STATUSES] } };

export function isOpenTaskStatus(status: TaskStatus | string): status is OpenTaskStatus {
  return (OPEN_TASK_STATUSES as readonly string[]).includes(status);
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: "Pendiente",
  in_progress: "En proceso",
  blocked: "Bloqueada",
  done: "Terminada",
};

/** Tono de `Badge` para cada estado. */
export const TASK_STATUS_TONES = {
  pending: "neutral",
  in_progress: "blue",
  blocked: "red",
  done: "emerald",
} as const satisfies Record<TaskStatus, string>;

/** Largo máximo de una devolución o del motivo de un bloqueo. */
export const TASK_COMMENT_MAX = 2000;

/**
 * Valida un cambio de estado desde el menú (Pendiente / En proceso /
 * Bloqueada). Terminar va por «Hecha» (completeTaskTx); una tarea terminada
 * no se reabre desde acá (decisión del dueño, v227: queda el «Deshacer»).
 */
export function validateStatusChange(
  from: TaskStatus,
  to: string,
  reason: string,
): { ok: true; to: OpenTaskStatus; reason: string | null } | { ok: false; error: string } {
  if (!isOpenTaskStatus(to)) return { ok: false, error: "Estado inválido." };
  if (from === "done") return { ok: false, error: "La tarea ya está terminada." };
  if (from === to) return { ok: false, error: `La tarea ya está ${TASK_STATUS_LABELS[to].toLowerCase()}.` };
  const trimmed = reason.trim();
  if (to === "blocked" && !trimmed) return { ok: false, error: "Contá por qué está bloqueada." };
  if (trimmed.length > TASK_COMMENT_MAX) return { ok: false, error: "El texto es demasiado largo." };
  return { ok: true, to, reason: trimmed || null };
}

/** Texto de la línea automática de un cambio de estado en el hilo. */
export function statusChangeLine(from: TaskStatus | null, to: TaskStatus | null): string {
  if (to === "done") return "la marcó terminada";
  if (to === "blocked") return "la marcó bloqueada";
  if (to === "in_progress") return "la pasó a en proceso";
  if (to === "pending") return from === "done" ? "la reabrió" : "la volvió a pendiente";
  return "cambió el estado";
}

/**
 * A quién avisa una devolución nueva (decisión del dueño, v227): al creador y
 * al asignado, menos a quien la escribió. Sin repetidos.
 */
export function commentNoticeRecipients(
  task: { createdById: string | null; assignedToId: string | null },
  authorId: string,
): string[] {
  const ids = [task.createdById, task.assignedToId].filter((id): id is string => !!id && id !== authorId);
  return [...new Set(ids)];
}
