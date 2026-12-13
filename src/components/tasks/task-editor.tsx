"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DateField, FormError, SelectField, TextField, TextareaField } from "@/components/ui/fields";
import { createTask, updateTask } from "@/app/(app)/tasks/actions";
import { formatDateInput } from "@/lib/datetime";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { describeRecurrence } from "@/lib/task-recurrence";
import { RentalPicker } from "@/components/cash/rental-picker";
import type { RentalPickerOption } from "@/lib/cash";
import type { TaskRow } from "@/lib/tasks";
import {
  RECURRENCE_INTERVAL_UNIT,
  RECURRENCE_OPTIONS,
  type RecurrenceFormFreq,
} from "@/components/tasks/recurrence-options";
import { ScheduledTimeField } from "@/components/tasks/scheduled-time-field";

export type UserOption = { id: string; name: string };
export type VehicleOption = { id: string; name: string | null; brand: string; model: string; plate: string };

/** Lo que trae el alta rápida al abrir "Más opciones". */
export type TaskDraft = {
  text: string;
  priority: "normal" | "high";
  dueDate: string; // "YYYY-MM-DD" o ""
  assignedToId: string;
  vehicleId: string;
  /** "Va a agenda" del alta rápida: la hora ("HH:MM", puede venir vacía) o null. */
  scheduledTime: string | null;
};

/**
 * Formulario completo de una tarea (v202): el mismo para el alta ("Más
 * opciones" del alta rápida) y para la edición (detalle de la tarea), así no
 * hay dos copias de los campos. Se envía con `onSubmit` + transición, no con
 * `<form action>`: si el servidor devuelve un error, lo tipeado no se pierde
 * (el reset automático de React 19 solo pasa con `action`).
 */
export function TaskEditor({
  task,
  draft,
  users,
  vehicles,
  rentalOptions,
  currentUserId,
  onSaved,
  onCancel,
  onDelete,
}: {
  /** Edición de esta tarea; sin `task`, es un alta. */
  task?: TaskRow;
  draft?: TaskDraft;
  users: UserOption[];
  vehicles: VehicleOption[];
  rentalOptions: RentalPickerOption[];
  currentUserId: string;
  onSaved: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const isEdit = Boolean(task);
  const [dueDate, setDueDate] = useState(() => (task?.dueDate ? formatDateInput(task.dueDate) : (draft?.dueDate ?? "")));
  const [scheduled, setScheduled] = useState((task?.scheduledTime ?? draft?.scheduledTime) != null);
  const [recurrenceFreq, setRecurrenceFreq] = useState<RecurrenceFormFreq>(task?.recurrence?.freq ?? "none");
  const [scope, setScope] = useState<"instance" | "series">("instance");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const repeats = isEdit ? Boolean(task?.recurrenceId && task.recurrence) : recurrenceFreq !== "none";
  const showRule = isEdit ? scope === "series" : recurrenceFreq !== "none";
  const dateHint = scheduled
    ? "Obligatoria para la agenda"
    : repeats
      ? "Obligatoria para poder repetir"
      : "Opcional";

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = task ? await updateTask(task.id, formData) : await createTask(formData);
      if (result.error) setError(result.error);
      else onSaved();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="dueDate" value={dueDate} />
      {isEdit && <input type="hidden" name="scope" value={scope} />}
      <TextareaField
        id="text"
        label="Tarea"
        required
        rows={2}
        defaultValue={task?.text ?? draft?.text ?? ""}
        placeholder="Ej: lavar el auto, comprar tal cosa…"
      />
      <div className="grid grid-cols-2 gap-3">
        <SelectField id="priority" label="Prioridad" defaultValue={task?.priority ?? draft?.priority ?? "normal"}>
          <option value="normal">Normal</option>
          <option value="high">Alta</option>
        </SelectField>
        <DateField id="dueDateInput" label="Fecha" hint={dateHint} value={dueDate} onChange={setDueDate} />
      </div>
      <ScheduledTimeField checked={scheduled} onCheckedChange={setScheduled} defaultTime={task?.scheduledTime ?? draft?.scheduledTime} />

      {!isEdit && (
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            id="recurrenceFreq"
            label="Repetir"
            value={recurrenceFreq}
            onChange={(e) => setRecurrenceFreq(e.target.value as RecurrenceFormFreq)}
          >
            {RECURRENCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectField>
          {showRule && (
            <TextField
              id="recurrenceInterval"
              label={`Cada (${RECURRENCE_INTERVAL_UNIT(recurrenceFreq)})`}
              type="number"
              min={1}
              max={365}
              defaultValue={1}
            />
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <SelectField id="assignedToId" label="Asignar a" defaultValue={task ? (task.assignedToId ?? "") : (draft?.assignedToId ?? "")}>
          <option value="">Sin asignar</option>
          {users.some((u) => u.id === currentUserId) ? <option value={currentUserId}>Yo</option> : null}
          {users
            .filter((u) => u.id !== currentUserId)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </SelectField>
        <SelectField id="vehicleId" label="Vehículo" defaultValue={task ? (task.vehicleId ?? "") : (draft?.vehicleId ?? "")}>
          <option value="">Sin vehículo</option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {vehicleLabelWithPlate(v)}
            </option>
          ))}
        </SelectField>
      </div>
      <RentalPicker
        options={rentalOptions}
        initial={
          task?.rental
            ? { id: task.rental.id, clientName: task.rental.clientName, bookingId: null, plate: null, vehicleName: null, label: task.rental.clientName }
            : null
        }
      />

      {isEdit && task?.recurrenceId && task.recurrence && (
        <div className="flex flex-col gap-2 rounded-lg border border-foreground/10 bg-foreground/[0.03] p-3">
          <p className="text-xs font-medium text-foreground/70">{describeRecurrence(task.recurrence)}</p>
          <fieldset className="flex flex-col gap-1.5 text-sm text-foreground/80">
            <label className="flex items-center gap-2">
              <input type="radio" checked={scope === "instance"} onChange={() => setScope("instance")} className="h-4 w-4" />
              Esta tarea nada más
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={scope === "series"} onChange={() => setScope("series")} className="h-4 w-4" />
              Esta y las futuras (toda la serie)
            </label>
          </fieldset>
          {showRule && (
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                id="recurrenceFreq"
                label="Repetir"
                value={recurrenceFreq}
                onChange={(e) => setRecurrenceFreq(e.target.value as RecurrenceFormFreq)}
              >
                {RECURRENCE_OPTIONS.filter((o) => o.value !== "none").map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </SelectField>
              <TextField
                id="recurrenceInterval"
                label={`Cada (${RECURRENCE_INTERVAL_UNIT(recurrenceFreq)})`}
                type="number"
                min={1}
                max={365}
                defaultValue={task.recurrence.interval}
              />
            </div>
          )}
        </div>
      )}

      {error && <FormError>{error}</FormError>}
      <div className="mt-1 flex items-center gap-3">
        <button type="button" onClick={onCancel} className="text-sm text-foreground/60">
          Cancelar
        </button>
        {onDelete && (
          <button type="button" onClick={onDelete} className="text-sm font-medium text-red-600">
            Eliminar
          </button>
        )}
        <Button type="submit" disabled={pending} aria-busy={pending} className="ml-auto">
          {pending ? "Guardando…" : isEdit ? "Guardar" : "Agregar tarea"}
        </Button>
      </div>
    </form>
  );
}
