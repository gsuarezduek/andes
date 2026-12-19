import { paceLabel, type TeamGoal } from "@/lib/task-goal";

/**
 * Meta del equipo del mes (v254), arriba de /tasks. Solo números del equipo:
 * a propósito no hay ranking ni números por persona (decisión del dueño).
 */
export function TeamGoalCard({ goal }: { goal: TeamGoal }) {
  const reached = goal.goal !== null && goal.done >= goal.goal;
  const tasksWord = (n: number) => (n === 1 ? "tarea" : "tareas");

  return (
    <section
      aria-label="Meta del equipo"
      className={`flex flex-col gap-2 rounded-xl border px-4 py-3 ${
        reached
          ? "border-emerald-500/40 bg-emerald-500/5"
          : "border-foreground/10"
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">
          Meta del equipo · {goal.monthLabel}
        </h2>
        {goal.goal !== null && (
          <span className="text-xs text-foreground/50">{goal.progressPct}%</span>
        )}
      </div>

      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-bold tabular-nums">{goal.done}</span>
        <span className="text-sm text-foreground/70">
          {goal.goal !== null
            ? `de ${goal.goal} ${tasksWord(goal.goal)} hechas (las de ${goal.previousMonthLabel})`
            : `${tasksWord(goal.done)} hechas este mes`}
        </span>
      </p>

      {goal.goal !== null && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={goal.goal}
          aria-valuenow={Math.min(goal.done, goal.goal)}
          aria-label={`${goal.done} de ${goal.goal} tareas`}
          className="h-2.5 w-full overflow-hidden rounded-full bg-foreground/10"
        >
          <div
            className={`h-full rounded-full transition-[width] ${reached ? "bg-emerald-500" : "bg-blue-500"}`}
            style={{ width: `${goal.progressPct}%` }}
          />
        </div>
      )}

      <p className="text-sm font-medium leading-snug">
        {goal.goal === null
          ? "El mes que viene la meta va a ser superar este número."
          : reached
            ? goal.done > goal.goal
              ? `🎉 ¡Superaron ${goal.previousMonthLabel} por ${goal.done - goal.goal}!`
              : `🎉 ¡Igualaron ${goal.previousMonthLabel}! Una más y lo superan.`
            : `Faltan ${goal.remaining} para llegar a ${goal.previousMonthLabel}.`}
        {goal.paceDelta !== null && !reached && (
          <span
            className={`block text-xs font-normal ${
              goal.paceDelta > 0
                ? "text-emerald-700 dark:text-emerald-400"
                : goal.paceDelta < 0
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-foreground/60"
            }`}
          >
            {paceLabel(goal.paceDelta, goal.previousMonthLabel)}
          </span>
        )}
      </p>

      <p className="text-xs text-foreground/60">
        {goal.onTimePct !== null ? (
          <>
            <span className="font-semibold text-foreground/80">{goal.onTimePct}% a tiempo</span> (de {goal.onTimeBase} con
            fecha)
          </>
        ) : (
          "Ninguna terminada tenía fecha"
        )}
        {" · "}
        {goal.open} {goal.open === 1 ? "pendiente" : "pendientes"}
        {goal.overdue > 0 && (
          <span className="text-red-600 dark:text-red-400">
            {" "}
            ({goal.overdue} {goal.overdue === 1 ? "vencida" : "vencidas"})
          </span>
        )}
      </p>
    </section>
  );
}
