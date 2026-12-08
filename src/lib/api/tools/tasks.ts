import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { getPendingTasks, isTaskDueToday, isTaskOverdue, type TaskRow } from "@/lib/tasks";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { assertRange, dayKey, dayRangeUtc, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";

/** Tareas del equipo para agentes (v166), con el mismo criterio que /tasks. */

function taskView(t: TaskRow, now: Date) {
  return {
    id: t.id,
    text: t.text,
    priority: t.priority,
    status: t.status,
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
  };
}

const listTasks = defineTool({
  name: "list_tasks",
  title: "Tareas del equipo",
  description:
    "Tareas del equipo. Pendientes (por defecto): las que se ven en Tareas, ordenadas por vencimiento, marcando vencidas y las que vencen hoy (las recurrentes aparecen el día antes de su fecha). Terminadas: las completadas entre `from` y `to`. Se puede filtrar por persona asignada y por prioridad.",
  input: z.object({
    status: z.enum(["pending", "done"]).default("pending"),
    from: dayKey("Desde (solo para status done: fecha en que se completó)").optional(),
    to: dayKey("Hasta (solo para status done)").optional(),
    assigned_to: z.string().trim().max(60).optional().describe("Nombre (o parte) de la persona asignada; \"__none__\" = sin asignar"),
    priority: z.enum(["normal", "high"]).optional(),
    limit: z.number().int().min(1).max(500).default(200),
  }),
  async run(args) {
    const now = new Date();
    let rows: TaskRow[];
    if (args.status === "pending") {
      rows = await getPendingTasks({ priority: args.priority });
    } else {
      if (!args.from || !args.to) throw new ToolInputError("Para las terminadas mandá `from` y `to`.");
      assertRange(args.from, args.to);
      const { start, end } = dayRangeUtc(args.from, args.to);
      rows = await prisma.task.findMany({
        where: { status: "done", completedAt: { gte: start, lt: end }, ...(args.priority ? { priority: args.priority } : {}) },
        include: {
          vehicle: { select: { id: true, name: true, brand: true, model: true, plate: true } },
          rental: { select: { id: true, clientName: true } },
          recurrence: { select: { freq: true, interval: true, weekday: true, dayOfMonth: true, month: true, active: true } },
        },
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
