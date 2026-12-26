"use client";

import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { markRowRemoval } from "@/lib/client/row-removal";
import { completeTaskWithUndo, markTaskRead, reopenTask, type TaskUndoToken } from "@/app/(app)/tasks/actions";
import { CheckIcon } from "@/components/ui/icons";
import { normalizeSearch } from "@/lib/command-palette";
import { groupPendingTasksByUrgency } from "@/lib/task-grouping";
import {
  comparePendingTasks,
  groupTasksByKey,
  matchesTaskFilters,
  type TaskBoardFilters,
  type TaskGroupBy,
} from "@/lib/task-display";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import type { TaskRow as TaskRowData } from "@/lib/tasks";
import type { RentalPickerOption } from "@/lib/cash";
import { TaskRow, type TaskRowState } from "@/components/tasks/task-row";
import { TaskDetail } from "@/components/tasks/task-detail";
import type { UserOption, VehicleOption } from "@/components/tasks/task-editor";

export type BoardRow = { task: TaskRowData; overdue: boolean; dueToday: boolean; canEdit: boolean };
type ListKind = "pending" | "scheduled";
type DoneEntry = { row: BoardRow; list: ListKind; phase: "done" | "undoing" };

/** Cuánto queda la tarea tachada con "Deshacer" antes de irse de la lista. */
const UNDO_MS = 5000;

const NO_FILTERS: TaskBoardFilters = { person: "", vehicle: "", highOnly: false, bucket: null };

function matchesSearch(row: BoardRow, query: string): boolean {
  if (!query) return true;
  const haystack = normalizeSearch(
    [
      row.task.text,
      row.task.assignedToName,
      row.task.vehicle ? vehicleLabelWithPlate(row.task.vehicle) : null,
      row.task.rental?.clientName,
    ]
      .filter(Boolean)
      .join(" "),
  );
  return haystack.includes(query);
}

/** Filtros en la URL (para que sobrevivan a recargar o compartir el link), sin navegar. */
function syncUrl(f: TaskBoardFilters) {
  const params = new URLSearchParams();
  if (f.person) params.set("assignedTo", f.person);
  if (f.vehicle) params.set("vehicle", f.vehicle);
  if (f.highOnly) params.set("priority", "high");
  if (f.bucket) params.set("when", f.bucket);
  const qs = params.toString();
  window.history.replaceState(null, "", qs ? `/tasks?${qs}` : "/tasks");
}

/**
 * Tablero de pendientes de /tasks (v202). Todo el filtrado es del lado del
 * cliente sobre lo ya cargado (las pendientes son decenas, no miles): cada
 * toque filtra al instante, sin botón "Filtrar" ni ida y vuelta al servidor.
 *
 * "Hecha": la fila queda tachada en su lugar `UNDO_MS` con "Deshacer" (ver
 * TaskRow); el servidor la completa de inmediato y, si se deshace, `reopenTask`
 * revierte también la próxima ocurrencia y la nota de equipo (v202). Como el
 * servidor ya no la manda (revalidación), mientras dura la ventana se sigue
 * mostrando desde `done`.
 */
export function TasksBoard({
  pending,
  scheduled,
  unread,
  users,
  vehicles,
  rentalOptions,
  currentUserId,
  isAdmin,
  nowIso,
  initialFilters,
}: {
  pending: BoardRow[];
  scheduled: BoardRow[];
  /** Tareas con devoluciones nuevas para mí, en cualquier estado (v227). */
  unread: BoardRow[];
  users: UserOption[];
  vehicles: VehicleOption[];
  rentalOptions: RentalPickerOption[];
  currentUserId: string;
  isAdmin: boolean;
  nowIso: string;
  initialFilters: TaskBoardFilters;
}) {
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  const [filters, setFiltersState] = useState<TaskBoardFilters>(initialFilters);
  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState<TaskGroupBy>("urgency");
  const [done, setDone] = useState<Record<string, DoneEntry>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const completions = useRef(new Map<string, Promise<{ error?: string; undo?: TaskUndoToken }>>());

  useEffect(() => {
    const pendingTimers = timers.current;
    return () => pendingTimers.forEach((t) => clearTimeout(t));
  }, []);

  function setFilters(next: TaskBoardFilters) {
    setFiltersState(next);
    syncUrl(next);
  }

  function forget(id: string) {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    completions.current.delete(id);
    setDone((d) => {
      const next = { ...d };
      delete next[id];
      return next;
    });
  }

  function complete(row: BoardRow, list: ListKind) {
    const id = row.task.id;
    if (done[id]) return;
    setError(null);
    setDone((d) => ({ ...d, [id]: { row, list, phase: "done" } }));
    const promise = completeTaskWithUndo(id);
    completions.current.set(id, promise);
    promise.then((result) => {
      if (result.error) {
        forget(id);
        setError(result.error);
      }
    });
    // Se va de la lista cuando pasó la ventana Y el servidor ya respondió:
    // si se fuera antes, la fila volvería a verse pendiente (los datos del
    // servidor todavía la traen) hasta que llegue la respuesta.
    timers.current.set(
      id,
      setTimeout(() => {
        // `timers` sin el id = el usuario tocó "Deshacer" mientras tanto.
        promise.then(() => {
          if (!timers.current.has(id)) return;
          // Sale de la lista con un fundido y las de abajo suben (v289).
          startTransition(() => {
            markRowRemoval();
            forget(id);
          });
        });
      }, UNDO_MS),
    );
  }

  async function undo(id: string) {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setDone((d) => (d[id] ? { ...d, [id]: { ...d[id], phase: "undoing" } } : d));
    const completion = await completions.current.get(id);
    if (!completion?.undo) {
      forget(id);
      return;
    }
    const result = await reopenTask(id, completion.undo);
    if (result.error) setError(result.error);
    forget(id);
  }

  // Lo que viene del servidor + lo recién completado que el servidor ya no
  // manda, en el mismo orden de siempre (así no se corre de lugar).
  function withDone(rows: BoardRow[], list: ListKind): BoardRow[] {
    const ids = new Set(rows.map((r) => r.task.id));
    const extra = Object.values(done)
      .filter((e) => e.list === list && !ids.has(e.row.task.id))
      .map((e) => e.row);
    return [...rows, ...extra].sort((a, b) => comparePendingTasks(a.task, b.task));
  }

  const allPending = withDone(pending, "pending");
  const allScheduled = withDone(scheduled, "scheduled");
  const stillPending = allPending.filter((r) => done[r.task.id]?.phase !== "done");

  const query = normalizeSearch(search);
  const visible = allPending.filter((r) => matchesTaskFilters(r, filters) && matchesSearch(r, query));
  const visibleScheduled = allScheduled.filter((r) => matchesTaskFilters(r, { ...filters, bucket: null }));
  const countWith = (f: TaskBoardFilters) => stillPending.filter((r) => matchesTaskFilters(r, f)).length;
  const pendingCount = countWith(filters);

  const hasFilters = filters.person !== "" || filters.vehicle !== "" || filters.highOnly || filters.bucket !== null;
  const vehicleLabel = (id: string) => {
    const v = vehicles.find((x) => x.id === id);
    return v ? vehicleLabelWithPlate(v) : "Vehículo";
  };

  const groups =
    groupBy === "urgency"
      ? groupPendingTasksByUrgency(visible.map((r) => ({ ...r, dueDate: r.task.dueDate }))).map((g) => ({
          key: g.key,
          label: g.label,
          tone: g.key === "overdue" ? "text-red-600 dark:text-red-400" : g.key === "today" ? "text-amber-600 dark:text-amber-400" : "text-foreground/50",
          rows: g.tasks,
        }))
      : groupTasksByKey(visible, groupBy, vehicleLabel).map((g) => ({
          key: g.key,
          label: g.label,
          tone: "text-foreground/50",
          rows: g.tasks,
        }));

  const unreadIds = new Set(unread.map((r) => r.task.id));
  const openRow = openId ? [...allPending, ...allScheduled, ...unread].find((r) => r.task.id === openId) : undefined;

  // Las devoluciones se marcan leídas al cerrar el detalle, no al abrirlo: si
  // no, una tarea terminada (que solo llega por «Devoluciones nuevas») se iría
  // de la lista —y se cerraría su ventana— mientras se la está leyendo.
  function closeDetail() {
    if (openId && unreadIds.has(openId)) void markTaskRead(openId);
    setOpenId(null);
  }

  function rowState(id: string): TaskRowState {
    return done[id]?.phase ?? "pending";
  }

  function renderRows(rows: BoardRow[], list: ListKind, anchor = true) {
    return (
      <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
        {rows.map((row) => (
          <TaskRow
            key={row.task.id}
            task={row.task}
            overdue={row.overdue}
            dueToday={row.dueToday}
            now={now}
            state={rowState(row.task.id)}
            onComplete={() => complete(row, list)}
            onUndo={() => undo(row.task.id)}
            onOpen={() => setOpenId(row.task.id)}
            unread={unreadIds.has(row.task.id)}
            anchor={anchor}
          />
        ))}
      </ul>
    );
  }

  const cards: { key: string; label: string; count: number; active: boolean; tone: string; onClick: () => void }[] = [
    {
      key: "overdue",
      label: "Vencidas",
      count: countWith({ ...filters, bucket: "overdue" }),
      active: filters.bucket === "overdue",
      tone: "text-red-600 dark:text-red-400",
      onClick: () => setFilters({ ...filters, bucket: filters.bucket === "overdue" ? null : "overdue" }),
    },
    {
      key: "today",
      label: "Para hoy",
      count: countWith({ ...filters, bucket: "today" }),
      active: filters.bucket === "today",
      tone: "text-amber-600 dark:text-amber-400",
      onClick: () => setFilters({ ...filters, bucket: filters.bucket === "today" ? null : "today" }),
    },
    {
      key: "mine",
      label: "Mías",
      count: countWith({ ...filters, person: currentUserId }),
      active: filters.person === currentUserId,
      tone: "text-foreground",
      onClick: () => setFilters({ ...filters, person: filters.person === currentUserId ? "" : currentUserId }),
    },
  ];

  const filterSelect = (active: boolean) =>
    `h-9 max-w-44 shrink-0 rounded-full border bg-transparent pl-3 pr-2 text-sm outline-none ${
      active ? "border-foreground/60 bg-foreground/5 font-medium" : "border-foreground/15 text-foreground/70"
    }`;

  return (
    <div className="flex flex-col gap-5">
      {unread.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="unread-title">
          <h2 id="unread-title" className="text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
            Devoluciones nuevas ({unread.length})
          </h2>
          {renderRows(unread, "pending", false)}
        </section>
      )}

      <section className="flex flex-col gap-3" aria-label="Filtros">
        <div className="grid grid-cols-3 gap-2">
          {cards.map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={card.onClick}
              aria-pressed={card.active}
              className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors ${
                card.active ? "border-foreground/50 bg-foreground/[0.06]" : "border-foreground/10 hover:bg-foreground/[0.03]"
              }`}
            >
              <span className={`text-2xl font-bold tabular-nums leading-none ${card.count > 0 ? card.tone : "text-foreground/30"}`}>
                {card.count}
              </span>
              <span className="mt-1 text-xs font-medium text-foreground/60">{card.label}</span>
            </button>
          ))}
        </div>

        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1">
          <button
            type="button"
            aria-pressed={filters.highOnly}
            onClick={() => setFilters({ ...filters, highOnly: !filters.highOnly })}
            className={`inline-flex h-9 shrink-0 items-center rounded-full border px-3 text-sm transition-colors ${
              filters.highOnly ? "border-red-600 bg-red-600 font-medium text-white" : "border-foreground/15 text-foreground/70 hover:bg-foreground/5"
            }`}
          >
            Alta prioridad
          </button>
          <select
            value={filters.person}
            onChange={(e) => setFilters({ ...filters, person: e.target.value })}
            aria-label="Filtrar por persona"
            className={filterSelect(filters.person !== "")}
          >
            <option value="">Persona</option>
            <option value={currentUserId}>Yo</option>
            <option value="none">Sin asignar</option>
            <optgroup label="Equipo">
              {users
                .filter((u) => u.id !== currentUserId)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </optgroup>
          </select>
          <select
            value={filters.vehicle}
            onChange={(e) => setFilters({ ...filters, vehicle: e.target.value })}
            aria-label="Filtrar por vehículo"
            className={filterSelect(filters.vehicle !== "")}
          >
            <option value="">Vehículo</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {vehicleLabelWithPlate(v)}
              </option>
            ))}
          </select>
          {hasFilters && (
            <button
              type="button"
              onClick={() => setFilters(NO_FILTERS)}
              className="inline-flex h-9 shrink-0 items-center px-2 text-sm font-medium text-foreground/60 underline underline-offset-2"
            >
              Limpiar
            </button>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="pending-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="pending-title" className="text-sm font-semibold uppercase tracking-wide text-foreground/60">
            Pendientes{pendingCount > 0 ? ` (${pendingCount})` : ""}
          </h2>
          {isAdmin && (
            <div className="flex items-center gap-0.5 rounded-lg bg-foreground/[0.06] p-0.5 text-xs" role="group" aria-label="Agrupar por">
              {(
                [
                  ["urgency", "Urgencia"],
                  ["person", "Persona"],
                  ["vehicle", "Vehículo"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={groupBy === value}
                  onClick={() => setGroupBy(value)}
                  className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    groupBy === value ? "bg-background text-foreground shadow-sm" : "text-foreground/60"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {stillPending.length > 5 && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por texto, persona, vehículo o cliente…"
            aria-label="Buscar tarea pendiente"
            className="h-11 w-full rounded-lg border border-foreground/15 bg-transparent px-3 text-base outline-none focus:border-foreground/40"
          />
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-600">
            {error}
          </p>
        )}

        {stillPending.length === 0 && visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-foreground/10 px-4 py-8 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <CheckIcon className="size-5" />
            </span>
            <p className="font-semibold">Todo al día</p>
            <p className="text-sm text-foreground/60">No hay tareas pendientes.</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-foreground/10 px-4 py-6 text-center text-sm text-foreground/60">
            <p>{query ? `Ninguna tarea pendiente coincide con "${search}".` : "Ninguna tarea coincide con los filtros."}</p>
            {hasFilters && (
              <button type="button" onClick={() => setFilters(NO_FILTERS)} className="font-medium text-foreground underline">
                Ver todas
              </button>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-2">
              <h3 className={`text-xs font-semibold uppercase tracking-wide ${group.tone}`}>
                {group.label} ({group.rows.length})
              </h3>
              {renderRows(group.rows, "pending")}
            </div>
          ))
        )}
        <p className="sr-only" aria-live="polite">
          {Object.values(done).some((e) => e.phase === "done") ? "Tarea marcada como hecha. Podés deshacerlo." : ""}
        </p>
      </section>

      {visibleScheduled.length > 0 && (
        <section>
          <details>
            <summary className="cursor-pointer text-sm font-semibold uppercase tracking-wide text-foreground/60">
              Recurrentes programadas ({visibleScheduled.length})
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-xs text-foreground/60">
                Próximas repeticiones de tareas recurrentes. Aparecen en Pendientes el día antes de su fecha.
              </p>
              {renderRows(visibleScheduled, "scheduled")}
            </div>
          </details>
        </section>
      )}

      {openRow && (
        <TaskDetail
          key={openRow.task.id}
          task={openRow.task}
          overdue={openRow.overdue}
          dueToday={openRow.dueToday}
          canEdit={openRow.canEdit}
          now={now}
          users={users}
          vehicles={vehicles}
          rentalOptions={rentalOptions}
          currentUserId={currentUserId}
          onClose={closeDetail}
          onComplete={
            openRow.task.status === "done"
              ? undefined
              : () => {
                  closeDetail();
                  complete(openRow, allScheduled.some((r) => r.task.id === openRow.task.id) ? "scheduled" : "pending");
                }
          }
        />
      )}
    </div>
  );
}
