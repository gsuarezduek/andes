import Link from "next/link";
import { daysWord, streakHint, type StreakView } from "@/lib/task-streak";

/**
 * Racha personal de días sin tareas vencidas al lado del saludo del Home
 * (v256). Llama prendida si hoy ya suma; si queda algo, gris y con el borde
 * del color de lo que falta (rojo vencidas, ámbar de hoy). Lleva a /tasks.
 */
export function StreakBadge({ streak }: { streak: StreakView }) {
  const label = `Tu racha: ${streak.current} ${daysWord(streak.current)} sin vencidas. ${streakHint(streak)}.`;
  const border =
    streak.state === "safe"
      ? "border-foreground/15"
      : streak.overdue > 0
        ? "border-red-500/60"
        : "border-amber-500/60";
  return (
    <Link
      href="/tasks"
      aria-label={label}
      title={label}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 align-middle text-base font-semibold tabular-nums transition-colors hover:bg-foreground/5 ${border}`}
    >
      <span aria-hidden className={`leading-none ${streak.state === "safe" ? "" : "opacity-40 grayscale"}`}>
        🔥
      </span>
      {streak.current}
    </Link>
  );
}
