"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { isValidTime } from "@/lib/agenda";
import { Modal } from "@/components/ui/modal";
import { FormError } from "@/components/ui/fields";
import { createTask } from "@/app/(app)/tasks/actions";
import { formatDateInput } from "@/lib/datetime";
import { nextDayKey } from "@/lib/task-display";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import type { RentalPickerOption } from "@/lib/cash";
import { TaskEditor, type TaskDraft, type UserOption, type VehicleOption } from "@/components/tasks/task-editor";

type DueChoice = "none" | "today" | "tomorrow";

const chipBase = "inline-flex h-9 shrink-0 items-center rounded-full border px-3 text-sm transition-colors";
const chipOff = "border-foreground/15 text-foreground/70 hover:bg-foreground/5";
const chipOn = "border-foreground bg-foreground font-medium text-background";
const selectChip = (active: boolean) =>
  `${chipBase} max-w-44 bg-transparent pr-2 outline-none ${active ? "border-foreground/60 bg-foreground/5 font-medium text-foreground" : chipOff}`;

/**
 * Alta rápida de una tarea (v202): un campo que se guarda con Enter y, abajo,
 * atajos opcionales (Hoy/Mañana, Va a agenda con su hora, Alta, a quién, qué
 * auto). Lo menos común (repetir, reserva, otra fecha) queda en "Más
 * opciones", que abre
 * el formulario completo con lo ya cargado. Los atajos aparecen al tocar el
 * campo, para que la pantalla quede limpia mientras no se está cargando nada.
 */
export function QuickAddTask({
  users,
  vehicles,
  rentalOptions,
  currentUserId,
}: {
  users: UserOption[];
  vehicles: VehicleOption[];
  rentalOptions: RentalPickerOption[];
  currentUserId: string;
}) {
  const [text, setText] = useState("");
  const [due, setDue] = useState<DueChoice>("none");
  const [high, setHigh] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [time, setTime] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function dueKey(): string {
    const today = formatDateInput(new Date());
    return due === "today" ? today : due === "tomorrow" ? nextDayKey(today) : "";
  }

  function reset() {
    setText("");
    setDue("none");
    setHigh(false);
    setScheduled(false);
    setTime("");
    setAssignedToId("");
    setVehicleId("");
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = text.trim();
    if (!value || pending) return;
    if (scheduled && !isValidTime(time)) {
      setError("Elegí la hora para la agenda.");
      return;
    }
    const formData = new FormData();
    formData.set("text", value);
    formData.set("priority", high ? "high" : "normal");
    formData.set("dueDate", dueKey());
    formData.set("assignedToId", assignedToId);
    formData.set("vehicleId", vehicleId);
    if (scheduled) {
      formData.set("scheduled", "on");
      formData.set("scheduledTime", time);
    }
    setError(null);
    startTransition(async () => {
      const result = await createTask(formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(value);
      reset();
      inputRef.current?.focus();
    });
  }

  const draft: TaskDraft = {
    text,
    priority: high ? "high" : "normal",
    dueDate: dueKey(),
    assignedToId,
    vehicleId,
    scheduledTime: scheduled ? time : null,
  };
  const showChips = expanded || text.length > 0;

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(null);
          }}
          onFocus={() => setExpanded(true)}
          placeholder="Agregar tarea…"
          aria-label="Nueva tarea"
          enterKeyHint="done"
          maxLength={500}
          className="h-12 min-w-0 flex-1 rounded-xl border border-foreground/15 bg-transparent px-4 text-base outline-none placeholder:text-foreground/40 focus:border-foreground/40"
        />
        <button
          type="submit"
          disabled={!text.trim() || pending}
          aria-label="Agregar tarea"
          className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-foreground text-2xl font-light leading-none text-background disabled:opacity-30"
        >
          {pending ? "…" : "+"}
        </button>
      </form>

      {showChips && (
        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1">
          {(["today", "tomorrow"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={due === choice}
              // Con agenda la fecha es obligatoria: el chip cambia de día, no se apaga.
              onClick={() => setDue(due === choice && !scheduled ? "none" : choice)}
              className={`${chipBase} ${due === choice ? chipOn : chipOff}`}
            >
              {choice === "today" ? "Hoy" : "Mañana"}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={scheduled}
            onClick={() => {
              const next = !scheduled;
              setScheduled(next);
              setError(null);
              // La agenda necesita un día: sin fecha elegida, va a hoy.
              if (next && due === "none") setDue("today");
            }}
            className={`${chipBase} ${scheduled ? chipOn : chipOff}`}
          >
            Va a agenda
          </button>
          {scheduled && (
            <input
              type="time"
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                setError(null);
              }}
              aria-label="Hora de la agenda"
              autoFocus
              className={`${chipBase} w-28 bg-transparent outline-none ${time ? "border-foreground/60 bg-foreground/5 font-medium text-foreground" : "border-amber-500 text-foreground/70"}`}
            />
          )}
          <button
            type="button"
            aria-pressed={high}
            onClick={() => setHigh(!high)}
            className={`${chipBase} ${high ? "border-red-600 bg-red-600 font-medium text-white" : chipOff}`}
          >
            Alta
          </button>
          <select
            value={assignedToId}
            onChange={(e) => setAssignedToId(e.target.value)}
            aria-label="Asignar a"
            className={selectChip(assignedToId !== "")}
          >
            <option value="">Asignar a…</option>
            {users.some((u) => u.id === currentUserId) ? <option value={currentUserId}>Yo</option> : null}
            {users
              .filter((u) => u.id !== currentUserId)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </select>
          <select
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            aria-label="Vehículo"
            className={selectChip(vehicleId !== "")}
          >
            <option value="">Vehículo…</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {vehicleLabelWithPlate(v)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="inline-flex h-9 shrink-0 items-center px-2 text-sm font-medium text-foreground/60 underline underline-offset-2"
          >
            Más opciones
          </button>
        </div>
      )}

      {error && <FormError>{error}</FormError>}
      {saved && !error && (
        <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
          ✓ Agregada: {saved}
        </p>
      )}

      {moreOpen && (
        <Modal open onClose={() => setMoreOpen(false)} title="Nueva tarea" className="max-w-lg">
          <TaskEditor
            draft={draft}
            users={users}
            vehicles={vehicles}
            rentalOptions={rentalOptions}
            currentUserId={currentUserId}
            onSaved={() => {
              setMoreOpen(false);
              setSaved(null);
              reset();
            }}
            onCancel={() => setMoreOpen(false)}
          />
        </Modal>
      )}
    </div>
  );
}
