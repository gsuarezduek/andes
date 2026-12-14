"use client";

import { useMemo, useState } from "react";
import { markTaskRead } from "@/app/(app)/tasks/actions";
import { CheckIcon, CommentIcon } from "@/components/ui/icons";
import { TaskDetail } from "@/components/tasks/task-detail";
import { formatTime } from "@/lib/datetime";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import type { TaskRow } from "@/lib/tasks";

export type CompletedGroup = { key: string; label: string; tasks: TaskRow[] };

/**
 * Historial de terminadas de /tasks, agrupado por día. Desde v227 cada fila
 * abre el detalle (sin editar ni completar) para leer el hilo y dejar una
 * devolución sobre lo que ya se hizo.
 */
export function CompletedTaskList({
  groups,
  unreadIds,
  currentUserId,
  nowIso,
}: {
  groups: CompletedGroup[];
  unreadIds: string[];
  currentUserId: string;
  nowIso: string;
}) {
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  const [openId, setOpenId] = useState<string | null>(null);
  const unread = new Set(unreadIds);
  const openTask = openId ? groups.flatMap((g) => g.tasks).find((t) => t.id === openId) : undefined;

  function close() {
    if (openId && unread.has(openId)) void markTaskRead(openId);
    setOpenId(null);
  }

  return (
    <>
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-foreground/50">{group.label}</h3>
          <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {group.tasks.map((task) => {
              const commentCount = task.comments.filter((c) => c.text).length;
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(task.id)}
                    className="flex w-full items-start gap-3 px-3 py-2.5 text-left text-sm hover:bg-foreground/[0.03]"
                  >
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <CheckIcon className="size-3" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-foreground/70 line-through decoration-foreground/30">{task.text}</span>
                      <span className="mt-0.5 block text-xs font-medium text-foreground/70">
                        Hecha por {task.completedByName ?? "—"}
                        {task.completedAt ? ` · ${formatTime(task.completedAt)}` : ""}
                      </span>
                      <span className="block text-xs text-foreground/50">
                        {task.assignedToName ? `Asignada a ${task.assignedToName}` : "Sin asignar"}
                        {" · creada por "}
                        {task.createdByName}
                        {task.vehicle ? ` · ${vehicleLabelWithPlate(task.vehicle)}` : ""}
                        {task.rental ? ` · ${task.rental.clientName}` : ""}
                      </span>
                    </span>
                    {(commentCount > 0 || unread.has(task.id)) && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 text-xs ${
                          unread.has(task.id) ? "font-semibold text-blue-600 dark:text-blue-400" : "text-foreground/50"
                        }`}
                        aria-label={`${commentCount} ${commentCount === 1 ? "devolución" : "devoluciones"}${unread.has(task.id) ? ", hay nuevas" : ""}`}
                      >
                        <CommentIcon />
                        {commentCount}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {openTask && (
        <TaskDetail
          key={openTask.id}
          task={openTask}
          overdue={false}
          dueToday={false}
          canEdit={false}
          now={now}
          users={[]}
          vehicles={[]}
          rentalOptions={[]}
          currentUserId={currentUserId}
          onClose={close}
        />
      )}
    </>
  );
}
