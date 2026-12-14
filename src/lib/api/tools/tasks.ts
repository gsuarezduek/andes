import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { getPendingTasks, isTaskDueToday, isTaskOverdue, ROW_INCLUDE, type TaskRow } from "@/lib/tasks";
import { TASK_STATUS_LABELS } from "@/lib/task-status";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { assertRange, dayKey, dayRangeUtc, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";

/** Tareas del equipo para agentes (v166), con el mismo criterio que /tasks. */

const COMMENTS_PER_TASK = 5;

function taskView(t: TaskRow, now: Date) {
  return {
    id: t.id,
    text: t.text,
    priority: t.priority,
    status: t.status,
    status_label: TASK_STATUS_LABELS[t.status],
    due_date: t.dueDate ? formatDateInput(t.dueDate) : null,
    scheduled_time: t.scheduledTime,
    overdue: isTaskOverdue(t, now),
    due_today: isTaskDueToday(t, now),
    assigned_to: t.assignedToName,
    vehicle: t.vehicle ? { id: t.vehicle.id, brand_model: vehicleBrandModel(t.vehicle), plate: t.vehicle.plate } : null,
    rental: t.rental ? { id: t.rental.id, client: t.rental.clientName } : null,
    recurring: t.recurrenceId != null,
    created_by: t.createdByName,
    created_at: when(t.createdAt),
    completed_at: when(t.completedAt),
    // Devoluciones del equipo (v227): las últimas, con el motivo de un bloqueo incluido.
    comments: t.comments
      .filter((c) => c.text)
      .slice(-COMMENTS_PER_TASK)
      .map((c) => ({ author: c.authorName, text: c.text, at: when(c.createdAt), blocked_reason: c.kind === "status_change" })),
  };
}

const listTasks = defineTool({
  name: "list_tasks",
  title: "Tareas del equipo",
  description:
    "Tareas del equipo. Abiertas (`open`, por defecto: pendientes, en proceso y bloqueadas): las que se ven en Tareas, ordenadas por vencimiento, marcando vencidas y las que vencen hoy (las recurrentes aparecen el día antes de su fecha). `pending`, `in_progress` o `blocked` filtran las abiertas por estado. Terminadas (`done`): las completadas entre `from` y `to`. Cada tarea trae sus últimas devoluciones del equipo. Se puede filtrar por persona asignada y por prioridad.",
  input: z.object({
    status: z.enum(["open", "pending", "in_progress", "blocked", "done"]).default("open"),
    from: dayKey("Desde (solo para status done: fecha en que se completó)").optional(),
    to: dayKey("Hasta (solo para status done)").optional(),
    assigned_to: z.string().trim().max(60).optional().describe("Nombre (o parte) de la persona asignada; \"__none__\" = sin asignar"),
    priority: z.enum(["normal", "high"]).optional(),
    limit: z.number().int().min(1).max(500).default(200),
  }),
  async run(args) {
    const now = new Date();
    let rows: TaskRow[];
    if (args.status !== "done") {
      const open = await getPendingTasks({ priority: args.priority });
      rows = args.status === "open" ? open : open.filter((t) => t.status === args.status);
    } else {
      if (!args.from || !args.to) throw new ToolInputError("Para las terminadas mandá `from` y `to`.");
      assertRange(args.from, args.to);
      const { start, end } = dayRangeUtc(args.from, args.to);
      rows = await prisma.task.findMany({
        where: { status: "done", completedAt: { gte: start, lt: end }, ...(args.priority ? { priority: args.priority } : {}) },
        include: ROW_INCLUDE,
        orderBy: { completedAt: "desc" },
      });
    }
    const who = args.assigned_to?.toLowerCase();
    const filtered = who
      ? rows.filter((t) => (who === "__none__" ? !t.assignedToId : t.assignedToName?.toLowerCase().includes(who)))
      : rows;
    return {
      status: args.status,
      total: filtered.length,
      truncated: filtered.length > args.limit,
      tasks: filtered.slice(0, args.limit).map((t) => taskView(t, now)),
    };
  },
});

export const TASK_TOOLS = [listTasks];
