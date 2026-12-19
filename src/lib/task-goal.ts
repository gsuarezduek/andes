/**
 * Meta del equipo en Tareas (v254). Módulo puro (sin Prisma): la consulta está
 * en `getTeamGoal` (`src/lib/tasks.ts`).
 *
 * Decisiones del dueño: es una meta del equipo, no un ranking por persona;
 * cuentan todas las tareas terminadas (también las que uno se crea y se
 * termina); se muestra el conteo y el % a tiempo; sin premio por ahora. La
 * meta es automática: llegar a las tareas que terminó el equipo el mes
 * anterior.
 */
import { formatDateInput } from "@/lib/datetime";

/** Lo que hace falta de cada tarea terminada. */
export type DoneTaskFact = {
  completedAt: Date;
  dueDate: Date | null;
  /** Aviso automático con una copia por admin (v211): todas las copias se
   *  cierran juntas, cuentan como una sola tarea. */
  alertKey: string | null;
};

/** Saca las copias repetidas de un mismo aviso automático (`alertKey`). */
export function dedupeDoneTasks<T extends DoneTaskFact>(tasks: T[]): T[] {
  const seen = new Set<string>();
  return tasks.filter((t) => {
    if (!t.alertKey) return true;
    if (seen.has(t.alertKey)) return false;
    seen.add(t.alertKey);
    return true;
  });
}

/**
 * A tiempo: se terminó el día de su fecha o antes (día de Mendoza, mismo
 * criterio que «Vencidas»: una tarea vence recién cuando pasa su día).
 * Sin fecha no aplica (`null`).
 */
export function finishedOnTime(task: DoneTaskFact): boolean | null {
  if (!task.dueDate) return null;
  return formatDateInput(task.completedAt) <= formatDateInput(task.dueDate);
}

export type TeamGoalInput = {
  /** «Diciembre», «noviembre». */
  monthLabel: string;
  previousMonthLabel: string;
  /** Terminadas en el mes en curso (sin deduplicar). */
  doneThisMonth: DoneTaskFact[];
  /** Terminadas en el mes anterior (sin deduplicar). */
  donePreviousMonth: DoneTaskFact[];
  /** Instante del mes anterior equivalente a «ahora» (para el ritmo). */
  previousMonthCutoff: Date;
  open: number;
  overdue: number;
};

export type TeamGoal = {
  monthLabel: string;
  previousMonthLabel: string;
  done: number;
  /** Lo que terminó el equipo el mes anterior. `null` si fue 0: sin meta. */
  goal: number | null;
  /** 0–100, para la barra. */
  progressPct: number;
  /** Cuántas faltan para llegar a la meta (0 si ya se llegó). */
  remaining: number;
  /** Diferencia contra lo que llevaba el equipo a esta altura del mes anterior. */
  paceDelta: number | null;
  /** % terminadas a tiempo, sobre las que tenían fecha. `null` si ninguna tenía. */
  onTimePct: number | null;
  onTimeBase: number;
  open: number;
  overdue: number;
};

export function buildTeamGoal(input: TeamGoalInput): TeamGoal {
  const thisMonth = dedupeDoneTasks(input.doneThisMonth);
  const lastMonth = dedupeDoneTasks(input.donePreviousMonth);
  const done = thisMonth.length;
  const goal = lastMonth.length > 0 ? lastMonth.length : null;
  const lastAtSamePoint = lastMonth.filter((t) => t.completedAt < input.previousMonthCutoff).length;

  const withDue = thisMonth.map(finishedOnTime).filter((v): v is boolean => v !== null);
  const onTime = withDue.filter(Boolean).length;

  return {
    monthLabel: input.monthLabel,
    previousMonthLabel: input.previousMonthLabel,
    done,
    goal,
    progressPct: goal ? Math.min(100, Math.round((done / goal) * 100)) : 0,
    remaining: goal ? Math.max(0, goal - done) : 0,
    paceDelta: goal ? done - lastAtSamePoint : null,
    onTimePct: withDue.length > 0 ? Math.round((onTime / withDue.length) * 100) : null,
    onTimeBase: withDue.length,
    open: input.open,
    overdue: input.overdue,
  };
}

/**
 * Instante del mes anterior que equivale a `now`: el mismo tiempo transcurrido
 * desde el principio del mes, sin pasarse del final del mes anterior (un 31
 * contra un mes de 30 días compara contra el mes entero).
 */
export function previousMonthCutoff(now: Date, monthStart: Date, prevStart: Date, prevEnd: Date): Date {
  const elapsed = now.getTime() - monthStart.getTime();
  return new Date(Math.min(prevStart.getTime() + elapsed, prevEnd.getTime()));
}

/** Frase del ritmo contra el mes anterior. */
export function paceLabel(delta: number, previousMonthLabel: string): string {
  if (delta === 0) return `Al mismo ritmo que ${previousMonthLabel}`;
  const n = Math.abs(delta);
  return `${n} ${n === 1 ? "tarea" : "tareas"} ${delta > 0 ? "arriba" : "abajo"} del ritmo de ${previousMonthLabel}`;
}
