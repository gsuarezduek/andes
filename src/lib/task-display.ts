import { formatDateInput } from "@/lib/datetime";
import type { Tone } from "@/components/ui/badge";

/**
 * Helpers puros de presentación de /tasks (v202). Sin `server-only`: los usa
 * el tablero (componente cliente). Todas las fechas se comparan como día de
 * Mendoza ("YYYY-MM-DD", `formatDateInput`), nunca por instante.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Días entre dos claves "YYYY-MM-DD" (b − a), sin depender de la zona del navegador. */
function dayKeyDiff(a: string, b: string): number {
  const toUtc = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/** Clave del día siguiente a una clave "YYYY-MM-DD". */
export function nextDayKey(key: string): string {
  const d = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) + DAY_MS);
  return d.toISOString().slice(0, 10);
}

const SHORT_DATE = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "short",
  timeZone: "America/Argentina/Mendoza",
});

/**
 * Fecha de una tarea pendiente en lenguaje corto: "Hoy", "Mañana", "Ayer",
 * "Hace 3 días", "En 4 días", y más allá de una semana "12 dic" (con el año
 * si no es el actual). Con agenda suma la hora: "Hoy 15:00".
 */
export function relativeDueLabel(dueDate: Date, scheduledTime: string | null, now: Date): string {
  const dueKey = formatDateInput(dueDate);
  const todayKey = formatDateInput(now);
  const diff = dayKeyDiff(todayKey, dueKey);
  let label: string;
  if (diff === 0) label = "Hoy";
  else if (diff === 1) label = "Mañana";
  else if (diff === -1) label = "Ayer";
  else if (diff < -1) label = `Hace ${-diff} días`;
  else if (diff < 7) label = `En ${diff} días`;
  else {
    label = SHORT_DATE.format(dueDate).replace(".", "");
    if (dueKey.slice(0, 4) !== todayKey.slice(0, 4)) label += ` ${dueKey.slice(0, 4)}`;
  }
  return scheduledTime ? `${label} ${scheduledTime}` : label;
}

/** Iniciales para el círculo del asignado: "Ana María López" → "AL", "Ana" → "A". */
export function personInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return `${first}${last}`.toUpperCase();
}

/** Primer nombre, para la fila (el nombre completo va en el detalle). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

// Sin rojo ni ámbar: en Tareas esos colores son de urgencia (vencida / hoy).
const PERSON_TONES: Tone[] = ["blue", "emerald", "violet", "orange", "neutral"];

/** Color estable por persona (mismo id → mismo color en cada carga). */
export function personTone(id: string): Tone {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return PERSON_TONES[Math.abs(hash) % PERSON_TONES.length];
}

export type TaskGroupBy = "urgency" | "person" | "vehicle";

type GroupableTask = {
  assignedToId: string | null;
  assignedToName: string | null;
  vehicleId: string | null;
};

export type TaskKeyGroup<T> = { key: string; label: string; tasks: T[] };

/**
 * Agrupa por persona asignada o por vehículo (para admin, "¿quién tiene
 * cuánto?"). Grupos alfabéticos y el de "Sin asignar"/"Sin vehículo" al
 * final; dentro de cada grupo conserva el orden de entrada (por fecha).
 */
export function groupTasksByKey<T extends { task: GroupableTask }>(
  rows: T[],
  by: "person" | "vehicle",
  vehicleLabel: (vehicleId: string) => string,
): TaskKeyGroup<T>[] {
  const groups = new Map<string, TaskKeyGroup<T>>();
  for (const row of rows) {
    const id = by === "person" ? row.task.assignedToId : row.task.vehicleId;
    const key = id ?? "none";
    let group = groups.get(key);
    if (!group) {
      const label =
        by === "person"
          ? id
            ? (row.task.assignedToName ?? "Sin nombre")
            : "Sin asignar"
          : id
            ? vehicleLabel(id)
            : "Sin vehículo";
      group = { key, label, tasks: [] };
      groups.set(key, group);
    }
    group.tasks.push(row);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === "none") return 1;
    if (b.key === "none") return -1;
    return a.label.localeCompare(b.label, "es");
  });
}

export type TaskBucket = "overdue" | "today";

/** Filtros del tablero de /tasks. `person`: "" = todas, "none" = sin asignar, o un id. */
export type TaskBoardFilters = {
  person: string;
  vehicle: string;
  highOnly: boolean;
  bucket: TaskBucket | null;
};

type FilterableRow = {
  overdue: boolean;
  dueToday: boolean;
  task: { assignedToId: string | null; vehicleId: string | null; priority: string };
};

export function matchesTaskFilters(row: FilterableRow, f: TaskBoardFilters): boolean {
  if (f.person === "none" ? row.task.assignedToId !== null : f.person && row.task.assignedToId !== f.person) return false;
  if (f.vehicle && row.task.vehicleId !== f.vehicle) return false;
  if (f.highOnly && row.task.priority !== "high") return false;
  if (f.bucket === "overdue" && !row.overdue) return false;
  if (f.bucket === "today" && !row.dueToday) return false;
  return true;
}

/** Orden de las pendientes: por fecha (las sin fecha al final) y después por alta. */
export function comparePendingTasks(
  a: { dueDate: Date | null; createdAt: Date },
  b: { dueDate: Date | null; createdAt: Date },
): number {
  if (a.dueDate && b.dueDate && a.dueDate.getTime() !== b.dueDate.getTime()) return a.dueDate.getTime() - b.dueDate.getTime();
  if (a.dueDate && !b.dueDate) return -1;
  if (!a.dueDate && b.dueDate) return 1;
  return a.createdAt.getTime() - b.createdAt.getTime();
}

const LONG_DATE = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Argentina/Mendoza",
});

/** Fecha completa para el detalle: "Jueves 17 de diciembre" (con el año si no es el actual). */
export function longDueLabel(dueDate: Date, now: Date): string {
  const text = LONG_DATE.format(dueDate).replace(",", "");
  const year = formatDateInput(dueDate).slice(0, 4);
  const withYear = year === formatDateInput(now).slice(0, 4) ? text : `${text} de ${year}`;
  return withYear.charAt(0).toUpperCase() + withYear.slice(1);
}
