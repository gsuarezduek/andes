"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteCard } from "@/components/ui/confirm-delete-card";
import { CheckIcon } from "@/components/ui/icons";
import { deleteTask } from "@/app/(app)/tasks/actions";
import { formatDateTime } from "@/lib/datetime";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { describeRecurrence } from "@/lib/task-recurrence";
import { longDueLabel, relativeDueLabel } from "@/lib/task-display";
import type { TaskRow } from "@/lib/tasks";
import type { RentalPickerOption } from "@/lib/cash";
import { PersonAvatar } from "@/components/tasks/task-row";
import { TaskEditor, type UserOption, type VehicleOption } from "@/components/tasks/task-editor";
import { TaskStatusControl } from "@/components/tasks/task-status-control";
import { TaskThread } from "@/components/tasks/task-thread";
import { isOpenTaskStatus } from "@/lib/task-status";

function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-foreground/50">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/**
 * Detalle de una tarea en ventana (v202): todo lo que no entra en la fila
 * (quién la creó, la repetición, la fecha completa) y las acciones. Editar y
 * eliminar pasan dentro de la misma ventana, así la lista de atrás no se mueve.
 * Desde v227 también el estado (abierta) y el hilo de devoluciones; una tarea
 * terminada se abre igual (historial, devoluciones nuevas) para leer y responder.
 */
export function TaskDetail({
  task,
  overdue,
  dueToday,
  canEdit,
  now,
  users,
  vehicles,
  rentalOptions,
  currentUserId,
  onComplete,
  onClose,
}: {
  task: TaskRow;
  overdue: boolean;
  dueToday: boolean;
  canEdit: boolean;
  now: Date;
  users: UserOption[];
  vehicles: VehicleOption[];
  rentalOptions: RentalPickerOption[];
  currentUserId: string;
  /** Sin `onComplete` (historial) no se ofrece marcarla hecha. */
  onComplete?: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "confirmDelete">("view");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const title = mode === "edit" ? "Editar tarea" : mode === "confirmDelete" ? "Eliminar tarea" : "Tarea";

  return (
    <Modal open onClose={onClose} title={title} className="max-w-lg">
      {mode === "edit" ? (
        <TaskEditor
          task={task}
          users={users}
          vehicles={vehicles}
          rentalOptions={rentalOptions}
          currentUserId={currentUserId}
          onSaved={onClose}
          onCancel={() => setMode("view")}
          onDelete={() => setMode("confirmDelete")}
        />
      ) : mode === "confirmDelete" ? (
        <ConfirmDeleteCard
          as="div"
          message={<>¿Eliminar la tarea &quot;{task.text}&quot;?</>}
          error={deleteError}
          action={async (formData) => {
            const result = await deleteTask(task.id, formData);
            if (result.error) setDeleteError(result.error);
            else onClose();
          }}
          onCancel={() => setMode("edit")}
        >
          {task.recurrenceId && (
            <label className="flex items-center gap-2 text-xs text-foreground/70">
              <input type="checkbox" name="stopSeries" className="h-4 w-4" />
              Detener la repetición (no generar más ocurrencias)
            </label>
          )}
        </ConfirmDeleteCard>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="whitespace-pre-wrap break-words text-lg font-semibold leading-snug">{task.text}</p>
            <div className="flex flex-wrap items-center gap-2">
              {isOpenTaskStatus(task.status) ? (
                <TaskStatusControl taskId={task.id} taskText={task.text} status={task.status} size="lg" />
              ) : (
                <Badge tone="emerald">
                  Terminada{task.completedByName ? ` por ${task.completedByName}` : ""}
                  {task.completedAt ? ` · ${formatDateTime(task.completedAt)}` : ""}
                </Badge>
              )}
              {task.priority === "high" && <Badge tone="red">Prioridad alta</Badge>}
            </div>
          </div>

          {task.details && (
            <p className="whitespace-pre-wrap break-words rounded-lg bg-foreground/[0.04] p-3 text-sm leading-relaxed text-foreground/80">
              {task.details}
            </p>
          )}
          {task.linkHref && (
            <Link
              href={task.linkHref}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-foreground/15 px-4 text-sm font-medium hover:bg-foreground/[0.04]"
            >
              {task.linkHref.startsWith("/caja/cheques") ? "Ver cheques" : "Abrir"} →
            </Link>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <DetailItem label="Fecha">
              {task.dueDate ? (
                <span className={overdue ? "text-red-600 dark:text-red-400" : dueToday ? "text-amber-600 dark:text-amber-400" : ""}>
                  {longDueLabel(task.dueDate, now)}
                  {task.scheduledTime ? ` · ${task.scheduledTime}` : ""}
                  <span className="block text-xs text-foreground/50">{relativeDueLabel(task.dueDate, null, now)}</span>
                </span>
              ) : (
                <span className="text-foreground/50">Sin fecha</span>
              )}
            </DetailItem>
            <DetailItem label="Asignada a">
              {task.assignedToId && task.assignedToName ? (
                <span className="inline-flex items-center gap-1.5">
                  <PersonAvatar id={task.assignedToId} name={task.assignedToName} className="size-6 text-[11px]" />
                  {task.assignedToName}
                </span>
              ) : (
                <span className="text-foreground/50">Sin asignar</span>
              )}
            </DetailItem>
            {task.vehicle && (
              <DetailItem label="Vehículo">
                <Link href={`/vehicles/${task.vehicle.id}`} className="underline">
                  {vehicleLabelWithPlate(task.vehicle)}
                </Link>
              </DetailItem>
            )}
            {task.rental && (
              <DetailItem label="Reserva">
                <Link href={`/rentals/${task.rental.id}`} className="underline">
                  {task.rental.clientName}
                </Link>
              </DetailItem>
            )}
            {task.recurrenceId && task.recurrence && (
              <DetailItem label="Se repite">
                {task.recurrence.active ? describeRecurrence(task.recurrence) : "Repetición detenida"}
              </DetailItem>
            )}
            <DetailItem label="Creada">
              por {task.createdByName}
              <span className="block text-xs text-foreground/50">{formatDateTime(task.createdAt)}</span>
            </DetailItem>
          </dl>

          <TaskThread taskId={task.id} comments={task.comments} />

          <div className="flex flex-col gap-2">
            {onComplete && isOpenTaskStatus(task.status) && (
              <Button type="button" onClick={onComplete} className="w-full">
                <CheckIcon />
                Marcar como hecha
              </Button>
            )}
            {canEdit && (
              <Button type="button" variant="secondary" onClick={() => setMode("edit")} className="w-full">
                Editar
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
