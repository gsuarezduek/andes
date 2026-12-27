"use client";

import { Badge, toneClasses } from "@/components/ui/badge";
import { CheckIcon, CommentIcon, RepeatIcon } from "@/components/ui/icons";
import { TaskStatusControl } from "@/components/tasks/task-status-control";
import { isOpenTaskStatus } from "@/lib/task-status";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { describeRecurrence } from "@/lib/task-recurrence";
import { firstName, personInitials, personTone, relativeDueLabel } from "@/lib/task-display";
import type { TaskRow as TaskRowData } from "@/lib/tasks";
import { RowTransition } from "@/components/ui/row-transition";

export type TaskRowState = "pending" | "done" | "undoing";

/** Círculo con las iniciales del asignado, con un color estable por persona. */
export function PersonAvatar({ id, name, className = "size-5 text-[10px]" }: { id: string; name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${toneClasses[personTone(id)]} ${className}`}
    >
      {personInitials(name)}
    </span>
  );
}

/**
 * Fila de una tarea pendiente en /tasks (v202). Solo lectura: el círculo de
 * la izquierda la marca hecha (44px de área táctil), tocar el resto abre el
 * detalle (ver TaskDetail), donde se edita o se borra. La urgencia se marca
 * una sola vez, en el color de la fecha (el grupo ya dice "Vencidas"/"Para hoy").
 *
 * Recién completada (`state="done"`) queda en su lugar, tachada y con
 * "Deshacer", unos segundos: así la lista no se corre bajo el dedo (lo que
 * antes hacía que un segundo toque cayera en otra tarea, v60).
 *
 * v227: a la derecha, el estado (etiqueta que abre el menú); un punto azul
 * marca devoluciones nuevas para mí y el globo, cuántas tiene. También se usa
 * para una tarea ya terminada (en «Devoluciones nuevas»): círculo lleno y sin
 * acciones más que abrirla.
 */
export function TaskRow({
  task,
  overdue,
  dueToday,
  now,
  state,
  onComplete,
  onUndo,
  onOpen,
  unread = false,
  anchor = true,
}: {
  task: TaskRowData;
  unread?: boolean;
  /** `id` para el link `#task-…` del Home; apagado en la copia de «Devoluciones nuevas». */
  anchor?: boolean;
  overdue: boolean;
  dueToday: boolean;
  now: Date;
  state: TaskRowState;
  onComplete: () => void;
  onUndo: () => void;
  onOpen: () => void;
}) {
  const closed = !isOpenTaskStatus(task.status);
  const done = state === "done" || closed;
  // Recién tocada (no una que ya venía cerrada): se anima la confirmación (v287).
  const justDone = state === "done" && !closed;
  const commentCount = task.comments.filter((c) => c.text).length;
  const dateTone = overdue ? "font-medium text-red-600 dark:text-red-400" : dueToday ? "font-medium text-amber-600 dark:text-amber-400" : "text-foreground/60";

  return (
    <RowTransition>
      <li
        id={anchor ? `task-${task.id}` : undefined}
        className="flex scroll-mt-4 items-start gap-1 pr-3 transition-colors hover:bg-foreground/[0.03] [&:target]:bg-blue-500/5 [&:target]:ring-2 [&:target]:ring-inset [&:target]:ring-blue-500/50"
      >
        <button
          type="button"
          onClick={onComplete}
          disabled={state !== "pending" || closed}
          aria-label={done ? "Tarea hecha" : `Marcar como hecha: ${task.text}`}
          aria-pressed={done}
          className="group flex size-11 shrink-0 items-center justify-center disabled:cursor-default"
        >
          <span
            className={`flex size-6 items-center justify-center rounded-full border-2 transition-colors ${
              done
                ? `${justDone ? "andes-pop " : ""}border-emerald-500 bg-emerald-500 text-white`
                : "border-foreground/25 text-transparent group-hover:border-emerald-500 group-hover:text-emerald-500/60 group-active:bg-emerald-500/15"
            }`}
          >
            <CheckIcon className="size-3.5" draw={justDone} />
          </span>
        </button>

        <button
          type="button"
          onClick={onOpen}
          disabled={state !== "pending"}
          className="min-w-0 flex-1 py-2.5 text-left disabled:cursor-default"
        >
          {unread && (
            <span className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400">
              <span aria-hidden="true" className="size-2 rounded-full bg-blue-500" />
              Devolución nueva
            </span>
          )}
          <span
            className={`block whitespace-pre-wrap break-words text-[15px] font-medium leading-snug ${
              done ? "text-foreground/60 line-through decoration-foreground/40" : ""
            }`}
          >
            {task.text}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-foreground/60">
            {task.assignedToId && task.assignedToName ? (
              <span className="inline-flex items-center gap-1" title={task.assignedToName}>
                <PersonAvatar id={task.assignedToId} name={task.assignedToName} />
                {firstName(task.assignedToName)}
              </span>
            ) : (
              <span className="text-foreground/45">Sin asignar</span>
            )}
            {task.vehicle && (
              <span className="rounded bg-foreground/[0.06] px-1.5 py-px font-mono text-[11px] tracking-wide" title={vehicleLabelWithPlate(task.vehicle)}>
                {task.vehicle.plate}
              </span>
            )}
            {task.rental && <span className="truncate">{task.rental.clientName}</span>}
            {commentCount > 0 && (
              <span className="inline-flex items-center gap-0.5" aria-label={`${commentCount} ${commentCount === 1 ? "devolución" : "devoluciones"}`}>
                <CommentIcon />
                {commentCount}
              </span>
            )}
            {task.recurrenceId && task.recurrence?.active && (
              <span title={describeRecurrence(task.recurrence)} aria-label={describeRecurrence(task.recurrence)}>
                <RepeatIcon />
              </span>
            )}
          </span>
        </button>

        <div className="flex shrink-0 flex-col items-end gap-1 py-2.5 text-xs">
          {closed ? (
            <Badge tone="emerald">Terminada</Badge>
          ) : state === "pending" ? (
            <>
              {task.dueDate && <span className={dateTone}>{relativeDueLabel(task.dueDate, task.scheduledTime, now)}</span>}
              {task.priority === "high" && <Badge tone="red">Alta</Badge>}
              {isOpenTaskStatus(task.status) && <TaskStatusControl taskId={task.id} taskText={task.text} status={task.status} />}
            </>
          ) : done ? (
            <button
              type="button"
              onClick={onUndo}
              className="-m-2 rounded-md p-2 text-sm font-semibold text-blue-600 dark:text-blue-400"
            >
              Deshacer
            </button>
          ) : (
            <span className="text-foreground/50">Deshaciendo…</span>
          )}
        </div>
      </li>
    </RowTransition>
  );
}
