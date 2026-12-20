import "server-only";
import { prisma } from "@/lib/prisma";
import { OPERATOR_FILTER } from "@/lib/users";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { OPEN_TASK_WHERE } from "@/lib/task-status";
import { firstName } from "@/lib/task-display";
import {
  addDaysKey,
  computeStreak,
  daysBetween,
  overdueAtClose,
  TEAM_SCOPE,
  todayLoad,
  type StreakTask,
  type StreakView,
} from "@/lib/task-streak";

/** Hasta cuánto para atrás se reconstruye la historia la primera vez. */
const BACKFILL_DAYS = 365;

type StreakUser = { id: string; name: string; createdAt: Date };
type DayRow = { day: string; scope: string; clean: boolean; overdue: number };

/** Quienes participan de la racha: operadores con «Con racha» (v256). */
const STREAK_USER_WHERE = { ...OPERATOR_FILTER, taskStreak: true };

async function loadUsers(): Promise<StreakUser[]> {
  return prisma.user.findMany({ where: STREAK_USER_WHERE, select: { id: true, name: true, createdAt: true }, orderBy: { name: "asc" } });
}

/**
 * Tareas que pueden estar abiertas al cierre de algún día desde `fromKey`:
 * con fecha y, o siguen abiertas, o se terminaron después de ese día.
 */
async function loadTasks(fromKey: string, assignedToId?: string): Promise<StreakTask[]> {
  const [tasks, outside] = await Promise.all([
    prisma.task.findMany({
      where: {
        dueDate: { not: null },
        assignedToId,
        OR: [OPEN_TASK_WHERE, { completedAt: { gte: mendozaWallTimeToUtc(`${fromKey}T00:00`) } }],
      },
      select: { dueDate: true, createdAt: true, completedAt: true, status: true, assignedToId: true },
    }),
    // Las tareas de quien está «Sin racha» tampoco cuentan para el equipo (v256).
    prisma.user.findMany({ where: { taskStreak: false }, select: { id: true } }),
  ]);
  const excluded = new Set(outside.map((u) => u.id));
  return tasks.filter((t) => !t.assignedToId || !excluded.has(t.assignedToId));
}

/** Primer día de la historia: el de la primera tarea, como mucho un año atrás. */
async function backfillStart(todayKey: string): Promise<string> {
  const first = await prisma.task.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const floor = addDaysKey(todayKey, -BACKFILL_DAYS);
  const firstKey = first ? formatDateInput(first.createdAt) : todayKey;
  return firstKey > floor ? firstKey : floor;
}

/** Filas (equipo + cada persona que ya existía ese día) de los días dados. */
function buildDayRows(tasks: StreakTask[], users: StreakUser[], days: string[]): DayRow[] {
  const rows: DayRow[] = [];
  for (const day of days) {
    const { team, byUser } = overdueAtClose(tasks, day);
    rows.push({ day, scope: TEAM_SCOPE, clean: team === 0, overdue: team });
    for (const u of users) {
      if (formatDateInput(u.createdAt) > day) continue;
      const overdue = byUser.get(u.id) ?? 0;
      rows.push({ day, scope: u.id, clean: overdue === 0, overdue });
    }
  }
  return rows;
}

/** Días cerrados que todavía no tienen foto (hasta ayer). */
async function missingDays(todayKey: string): Promise<string[]> {
  const last = await prisma.taskStreakDay.findFirst({ where: { scope: TEAM_SCOPE }, orderBy: { day: "desc" }, select: { day: true } });
  const from = last ? addDaysKey(dateToKey(last.day), 1) : await backfillStart(todayKey);
  return daysBetween(from, addDaysKey(todayKey, -1));
}

/**
 * Guarda la foto de los días ya cerrados que falten (la primera vez, la
 * historia reconstruida desde las tareas). Lo llama el cron de /api/sync cada
 * 15 min: apenas pasa la medianoche queda fijo el día anterior. Idempotente.
 */
export async function recordTaskStreakDays(now = new Date()): Promise<{ recorded: number }> {
  const todayKey = formatDateInput(now);
  const days = await missingDays(todayKey);
  if (days.length === 0) return { recorded: 0 };
  const [tasks, users] = await Promise.all([loadTasks(days[0]), loadUsers()]);
  const rows = buildDayRows(tasks, users, days);
  const { count } = await prisma.taskStreakDay.createMany({
    data: rows.map((r) => ({ ...r, day: keyToDate(r.day) })),
    skipDuplicates: true,
  });
  return { recorded: count };
}

export type PersonStreak = StreakView & { userId: string; name: string };

export type TaskStreaks = { team: StreakView; people: PersonStreak[] };

/**
 * Rachas para /tasks: la foto guardada de cada día, lo que falte guardar (si
 * el cron todavía no pasó) reconstruido en el momento, y hoy en vivo. No
 * escribe nada.
 */
export async function getTaskStreaks(now = new Date()): Promise<TaskStreaks> {
  const todayKey = formatDateInput(now);
  const yesterdayKey = addDaysKey(todayKey, -1);
  const [users, snapshots, pendingDays] = await Promise.all([
    loadUsers(),
    prisma.taskStreakDay.findMany({ orderBy: { day: "asc" }, select: { day: true, scope: true, clean: true } }),
    missingDays(todayKey),
  ]);
  const tasks = await loadTasks(pendingDays[0] ?? todayKey);

  const history = new Map<string, { day: string; clean: boolean }[]>();
  const push = (scope: string, day: string, clean: boolean) => {
    const list = history.get(scope) ?? [];
    list.push({ day, clean });
    history.set(scope, list);
  };
  for (const s of snapshots) push(s.scope, dateToKey(s.day), s.clean);
  for (const r of buildDayRows(tasks, users, pendingDays)) push(r.scope, r.day, r.clean);

  const today = todayLoad(tasks, todayKey);
  const empty = { overdue: 0, dueToday: 0 };

  // Nombre de pila, o el nombre entero si dos comparten el de pila.
  const firstNames = users.map((u) => firstName(u.name));
  const label = (u: StreakUser, i: number) =>
    firstNames.filter((n) => n === firstNames[i]).length > 1 ? u.name : firstNames[i];

  const people = users
    .map((u, i) => ({
      userId: u.id,
      name: label(u, i),
      ...computeStreak(history.get(u.id) ?? [], yesterdayKey, today.byUser.get(u.id) ?? empty),
    }))
    .sort((a, b) => b.current - a.current || a.name.localeCompare(b.name, "es"));

  return { team: computeStreak(history.get(TEAM_SCOPE) ?? [], yesterdayKey, today.team), people };
}

/**
 * Racha de una persona, para el Home (v256). `null` si no participa (sin
 * racha, inactiva o Socio). No escribe nada.
 */
export async function getUserStreak(userId: string, now = new Date()): Promise<StreakView | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, ...STREAK_USER_WHERE },
    select: { id: true, name: true, createdAt: true },
  });
  if (!user) return null;
  const todayKey = formatDateInput(now);
  const [snapshots, pendingDays] = await Promise.all([
    prisma.taskStreakDay.findMany({ where: { scope: userId }, orderBy: { day: "asc" }, select: { day: true, clean: true } }),
    missingDays(todayKey),
  ]);
  const tasks = await loadTasks(pendingDays[0] ?? todayKey, userId);
  const history = [
    ...snapshots.map((s) => ({ day: dateToKey(s.day), clean: s.clean })),
    ...buildDayRows(tasks, [user], pendingDays).filter((r) => r.scope === userId),
  ];
  const today = todayLoad(tasks, todayKey).byUser.get(userId) ?? { overdue: 0, dueToday: 0 };
  return computeStreak(history, addDaysKey(todayKey, -1), today);
}
