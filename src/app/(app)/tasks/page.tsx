import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { OPERATOR_FILTER } from "@/lib/users";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { QuickAddTask } from "@/components/tasks/quick-add-task";
import { TasksBoard, type BoardRow } from "@/components/tasks/tasks-board";
import { TeamTabs } from "@/components/tasks/team-tabs";
import { CompletedTaskList } from "@/components/tasks/completed-task-list";
import { StreakCard } from "@/components/tasks/streak-card";
import { getTaskStreaks } from "@/lib/task-streak-server";
import { getRentalPickerOptions } from "@/lib/cash";
import {
  getPendingTasks,
  getScheduledRecurringTasks,
  getCompletedTasksPage,
  getTasksWithUnreadComments,
  isTaskOverdue,
  isTaskDueToday,
  type TaskRow,
} from "@/lib/tasks";
import { groupCompletedTasksByDay } from "@/lib/task-grouping";
import type { TaskBoardFilters } from "@/lib/task-display";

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

  const [pending, scheduled, completed, unread, users, vehicles, rentalOptions, streaks] = await Promise.all([
    getPendingTasks({}),
    getScheduledRecurringTasks({}),
    getCompletedTasksPage(completedPage),
    getTasksWithUnreadComments(user.id),
    prisma.user.findMany({ where: OPERATOR_FILTER, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.vehicle.findMany({
      where: { archivedAt: null },
      orderBy: [{ brand: "asc" }, { model: "asc" }],
      select: { id: true, name: true, brand: true, model: true, plate: true },
    }),
    getRentalPickerOptions(),
    getTaskStreaks(),
  ]);

  const now = new Date();
  const toRow = (task: TaskRow, scheduledRow = false): BoardRow => ({
    task,
    overdue: !scheduledRow && isTaskOverdue(task, now),
    dueToday: !scheduledRow && isTaskDueToday(task, now),
    canEdit: task.status !== "done" && (isAdmin || task.createdById === user.id),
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

      <StreakCard streaks={streaks} currentUserId={user.id} />

      <QuickAddTask users={users} vehicles={vehicles} rentalOptions={rentalOptions} currentUserId={user.id} />

      <TasksBoard
        pending={pending.map((t) => toRow(t))}
        scheduled={scheduled.map((t) => toRow(t, true))}
        unread={unread.map((t) => toRow(t))}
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
              <CompletedTaskList
                groups={completedGroups}
                unreadIds={unread.map((t) => t.id)}
                currentUserId={user.id}
                nowIso={now.toISOString()}
              />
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
