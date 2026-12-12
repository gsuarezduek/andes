import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { OPERATOR_FILTER } from "@/lib/users";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { QuickAddTask } from "@/components/tasks/quick-add-task";
import { TasksBoard, type BoardRow } from "@/components/tasks/tasks-board";
import { TeamTabs } from "@/components/tasks/team-tabs";
import { CheckIcon } from "@/components/ui/icons";
import { getRentalPickerOptions } from "@/lib/cash";
import {
  getPendingTasks,
  getScheduledRecurringTasks,
  getCompletedTasksPage,
  isTaskOverdue,
  isTaskDueToday,
  type TaskRow,
} from "@/lib/tasks";
import { groupCompletedTasksByDay } from "@/lib/task-grouping";
import type { TaskBoardFilters } from "@/lib/task-display";
import { formatTime } from "@/lib/datetime";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";

export const metadata: Metadata = { title: "Tareas — Andes" };

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ assignedTo?: string; vehicle?: string; priority?: string; when?: string; cp?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const isAdmin = hasAdminAccess(user.role);
  const completedPage = Math.max(1, Number(sp.cp) || 1);

  // Los filtros se aplican en el cliente (TasksBoard); la URL solo trae el
  // estado inicial (links viejos con ?assignedTo=…, recargar la página).
  const initialFilters: TaskBoardFilters = {
    person: sp.assignedTo ?? "",
    vehicle: sp.vehicle ?? "",
    highOnly: sp.priority === "high",
    bucket: sp.when === "overdue" || sp.when === "today" ? sp.when : null,
  };

  const [pending, scheduled, completed, users, vehicles, rentalOptions] = await Promise.all([
    getPendingTasks({}),
    getScheduledRecurringTasks({}),
    getCompletedTasksPage(completedPage),
    prisma.user.findMany({ where: OPERATOR_FILTER, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.vehicle.findMany({
      where: { archivedAt: null },
      orderBy: [{ brand: "asc" }, { model: "asc" }],
      select: { id: true, name: true, brand: true, model: true, plate: true },
    }),
    getRentalPickerOptions(),
  ]);

  const now = new Date();
  const toRow = (task: TaskRow, scheduledRow = false): BoardRow => ({
    task,
    overdue: !scheduledRow && isTaskOverdue(task, now),
    dueToday: !scheduledRow && isTaskDueToday(task, now),
    canEdit: isAdmin || task.createdById === user.id,
  });
  const completedGroups = groupCompletedTasksByDay(completed.items, now);
  const completedPageHref = (page: number) => (page > 1 ? `/tasks?cp=${page}#historial` : "/tasks#historial");

  return (
    <div className="flex flex-col gap-5">
      <TeamTabs active="tasks" />
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Tareas</h1>
        <p className="text-sm text-foreground/60">Coordinación del equipo: lavados, trámites, compras y demás.</p>
      </div>

      <QuickAddTask users={users} vehicles={vehicles} rentalOptions={rentalOptions} currentUserId={user.id} />

      <TasksBoard
        pending={pending.map((t) => toRow(t))}
        scheduled={scheduled.map((t) => toRow(t, true))}
        users={users}
        vehicles={vehicles}
        rentalOptions={rentalOptions}
        currentUserId={user.id}
        isAdmin={isAdmin}
        nowIso={now.toISOString()}
        initialFilters={initialFilters}
      />

      <section className="flex flex-col gap-2">
        <details>
          <summary className="cursor-pointer text-sm font-semibold uppercase tracking-wide text-foreground/60">
            Historial de completadas{completed.total > 0 ? ` (${completed.total})` : ""}
          </summary>
          <div id="historial" className="mt-3 flex scroll-mt-4 flex-col gap-4">
            {completed.items.length === 0 ? (
              <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
                Todavía no se completó ninguna tarea.
              </p>
            ) : (
              completedGroups.map((group) => (
                <div key={group.key} className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-foreground/50">{group.label}</h3>
                  <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
                    {group.tasks.map((task) => (
                      <li key={task.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          <CheckIcon className="size-3" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-foreground/70 line-through decoration-foreground/30">{task.text}</p>
                          <p className="mt-0.5 text-xs font-medium text-foreground/70">
                            Hecha por {task.completedByName ?? "—"}
                            {task.completedAt ? ` · ${formatTime(task.completedAt)}` : ""}
                          </p>
                          <p className="text-xs text-foreground/50">
                            {task.assignedToName ? `Asignada a ${task.assignedToName}` : "Sin asignar"}
                            {" · creada por "}
                            {task.createdByName}
                            {task.vehicle ? ` · ${vehicleLabelWithPlate(task.vehicle)}` : ""}
                            {task.rental ? ` · ${task.rental.clientName}` : ""}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
            {completed.totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 py-1 text-sm">
                {completedPage > 1 ? (
                  <Link href={completedPageHref(completedPage - 1)} className="font-medium text-foreground/70 underline">
                    ← Anterior
                  </Link>
                ) : (
                  <span className="text-foreground/30">← Anterior</span>
                )}
                <span className="text-xs text-foreground/50">
                  Página {completedPage} de {completed.totalPages}
                </span>
                {completedPage < completed.totalPages ? (
                  <Link href={completedPageHref(completedPage + 1)} className="font-medium text-foreground/70 underline">
                    Siguiente →
                  </Link>
                ) : (
                  <span className="text-foreground/30">Siguiente →</span>
                )}
              </div>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
