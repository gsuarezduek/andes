/**
 * Racha de días sin tareas vencidas (v255), del equipo y de cada persona.
 * Módulo puro (sin Prisma): lo usan el cron que guarda la foto de cada día
 * (`task-streak-server.ts`) y la tarjeta de /tasks.
 *
 * Reglas (decisiones del dueño):
 * - Un día es «limpio» si al cerrarlo (00:00 del día siguiente, hora Mendoza)
 *   no quedaba abierta ninguna tarea con fecha de ese día o anterior. Para una
 *   persona cuentan sus tareas asignadas; para el equipo, todas (también las
 *   sin asignar), menos las de quien está «Sin racha» (v256, `User.taskStreak`).
 * - Hoy, como en Duolingo: si ya no queda nada abierto con fecha de hoy o
 *   anterior, el día ya suma; si queda, la racha espera (y se corta a la
 *   medianoche si no se termina).
 * - Todos ven la racha de todos; la propia también en el Home (v256).
 */
import type { TaskStatus } from "@prisma/client";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { isOpenTaskStatus } from "@/lib/task-status";

export const TEAM_SCOPE = "team";

/** Lo que hace falta de cada tarea para reconstruir un día. */
export type StreakTask = {
  dueDate: Date | null;
  createdAt: Date;
  completedAt: Date | null;
  status: TaskStatus;
  assignedToId: string | null;
};

/** "YYYY-MM-DD" desplazado `days` días. */
export function addDaysKey(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Días desde `fromKey` hasta `toKey` inclusive, en orden. Vacío si from > to. */
export function daysBetween(fromKey: string, toKey: string): string[] {
  const out: string[] = [];
  for (let k = fromKey; k <= toKey; k = addDaysKey(k, 1)) out.push(k);
  return out;
}

/**
 * Tareas que quedaban vencidas al cerrar el día `dayKey`: con fecha de ese día
 * o anterior, ya creadas, y abiertas a la medianoche (siguen abiertas o se
 * terminaron después). Una terminada sin `completedAt` (datos viejos) no cuenta.
 */
export function overdueAtClose(tasks: StreakTask[], dayKey: string): { team: number; byUser: Map<string, number> } {
  const closeAt = mendozaWallTimeToUtc(`${addDaysKey(dayKey, 1)}T00:00`);
  const byUser = new Map<string, number>();
  let team = 0;
  for (const t of tasks) {
    if (!t.dueDate || formatDateInput(t.dueDate) > dayKey || t.createdAt >= closeAt) continue;
    const openAtClose = isOpenTaskStatus(t.status) ? true : !!t.completedAt && t.completedAt >= closeAt;
    if (!openAtClose) continue;
    team += 1;
    if (t.assignedToId) byUser.set(t.assignedToId, (byUser.get(t.assignedToId) ?? 0) + 1);
  }
  return { team, byUser };
}

/** Estado de hoy: abiertas con fecha anterior a hoy (vencidas) y de hoy. */
export type TodayLoad = { overdue: number; dueToday: number };

export function todayLoad(tasks: StreakTask[], todayKey: string): { team: TodayLoad; byUser: Map<string, TodayLoad> } {
  const team: TodayLoad = { overdue: 0, dueToday: 0 };
  const byUser = new Map<string, TodayLoad>();
  for (const t of tasks) {
    if (!t.dueDate || !isOpenTaskStatus(t.status)) continue;
    const key = formatDateInput(t.dueDate);
    if (key > todayKey) continue;
    const field = key < todayKey ? "overdue" : "dueToday";
    team[field] += 1;
    if (t.assignedToId) {
      const load = byUser.get(t.assignedToId) ?? { overdue: 0, dueToday: 0 };
      load[field] += 1;
      byUser.set(t.assignedToId, load);
    }
  }
  return { team, byUser };
}

export type StreakState = "safe" | "pending";

export type StreakView = {
  /** Días seguidos limpios hasta hoy (hoy incluido si ya suma). */
  current: number;
  /** Mejor racha de la historia (incluye la actual). */
  best: number;
  /** safe: hoy ya suma. pending: queda algo con fecha de hoy o anterior. */
  state: StreakState;
  overdue: number;
  dueToday: number;
};

/**
 * Racha a partir de la historia (días cerrados en orden, hasta ayer; un día
 * que falta en la historia corta la racha: la persona no estaba) y de hoy.
 */
export function computeStreak(
  history: { day: string; clean: boolean }[],
  yesterdayKey: string,
  today: TodayLoad,
): StreakView {
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const h of history) {
    if (prev && addDaysKey(prev, 1) !== h.day) run = 0;
    run = h.clean ? run + 1 : 0;
    best = Math.max(best, run);
    prev = h.day;
  }
  // La racha que llega hasta ayer (si la historia termina antes, no hay).
  const tail = prev === yesterdayKey ? run : 0;
  const state: StreakState = today.overdue + today.dueToday === 0 ? "safe" : "pending";
  const current = tail + (state === "safe" ? 1 : 0);
  return { current, best: Math.max(best, current), state, overdue: today.overdue, dueToday: today.dueToday };
}

/** Frase debajo de una racha (equipo o persona). */
export function streakHint(view: StreakView): string {
  if (view.state === "safe") return "Hoy ya suma";
  const parts: string[] = [];
  if (view.overdue > 0) parts.push(`${view.overdue} ${view.overdue === 1 ? "vencida" : "vencidas"}`);
  if (view.dueToday > 0) parts.push(`${view.dueToday} de hoy`);
  const verb = view.overdue + view.dueToday === 1 ? "Queda" : "Quedan";
  return `${verb} ${parts.join(" y ")} para ${view.current > 0 ? "sumar el día" : "arrancar la racha"}`;
}

export function daysWord(n: number): string {
  return n === 1 ? "día" : "días";
}
