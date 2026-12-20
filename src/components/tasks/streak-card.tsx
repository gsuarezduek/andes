import { daysWord, streakHint, type StreakView } from "@/lib/task-streak";
import type { TaskStreaks } from "@/lib/task-streak-server";

/**
 * Rachas de días sin tareas vencidas (v255), arriba de /tasks: la del equipo y
 * la de cada persona (todos ven la de todos, decisión del dueño). La llama se
 * prende cuando el día de hoy ya suma, como en Duolingo.
 */
export function StreakCard({ streaks, currentUserId }: { streaks: TaskStreaks; currentUserId: string }) {
  const { team, people } = streaks;
  return (
    <section aria-label="Rachas sin vencidas" className="flex flex-col gap-3 rounded-xl border border-foreground/10 px-4 py-3">
      <div className="flex items-center gap-3">
        <Flame lit={team.state === "safe"} className="text-4xl" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-2xl font-bold tabular-nums">{team.current}</span>
            <span className="text-sm font-medium">{daysWord(team.current)} sin vencidas</span>
            <span className="text-xs text-foreground/50">· Equipo</span>
          </p>
          <p className={`text-xs ${hintTone(team)}`}>{streakHint(team)}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[11px] uppercase tracking-wide text-foreground/50">Récord</p>
          <p className="text-sm font-semibold tabular-nums">{team.best}</p>
        </div>
      </div>

      {people.length > 0 && (
        <ul aria-label="Racha de cada persona" className="flex flex-wrap gap-1.5">
          {people.map((p) => {
            const me = p.userId === currentUserId;
            return (
              <li
                key={p.userId}
                title={`${p.name}: ${p.current} ${daysWord(p.current)} · récord ${p.best} · ${streakHint(p)}`}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm ${
                  me ? "border-foreground/40 font-semibold" : "border-foreground/10"
                }`}
              >
                <span>{me ? "Vos" : p.name}</span>
                <Flame lit={p.state === "safe"} className="text-sm" />
                <span className="tabular-nums">{p.current}</span>
                {p.overdue > 0 ? (
                  <span className="text-xs font-normal text-red-600 dark:text-red-400">
                    · {p.overdue} {p.overdue === 1 ? "vencida" : "vencidas"}
                  </span>
                ) : p.dueToday > 0 ? (
                  <span className="text-xs font-normal text-amber-700 dark:text-amber-400">· {p.dueToday} hoy</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function hintTone(view: StreakView): string {
  if (view.state === "safe") return "text-emerald-700 dark:text-emerald-400";
  return view.overdue > 0 ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-400";
}

/** Llama prendida (el día ya suma) o apagada (queda algo por terminar hoy). */
function Flame({ lit, className }: { lit: boolean; className: string }) {
  return (
    <span aria-hidden className={`${className} leading-none ${lit ? "" : "opacity-40 grayscale"}`}>
      🔥
    </span>
  );
}
