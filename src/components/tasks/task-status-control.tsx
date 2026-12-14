"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { FormError, TextareaField } from "@/components/ui/fields";
import { toneClasses } from "@/components/ui/badge";
import { HOLD_REFRESH_ATTR } from "@/components/auto-refresh";
import { changeTaskStatus } from "@/app/(app)/tasks/actions";
import { readDraft, writeDraft } from "@/lib/client/local-draft";
import {
  OPEN_TASK_STATUSES,
  TASK_COMMENT_MAX,
  TASK_STATUS_LABELS,
  TASK_STATUS_TONES,
  type OpenTaskStatus,
} from "@/lib/task-status";

const DOT: Record<OpenTaskStatus, string> = {
  pending: "bg-foreground/35",
  in_progress: "bg-blue-500",
  blocked: "bg-red-500",
};

const HINT: Record<OpenTaskStatus, string> = {
  pending: "Todavía nadie la empezó.",
  in_progress: "Alguien ya la está haciendo.",
  blocked: "No se puede seguir: hay que contar por qué.",
};

/**
 * Estado de una tarea abierta como etiqueta que se toca (v227): abre un menú
 * con Pendiente / En proceso / Bloqueada. Bloqueada pide el motivo, que queda
 * como devolución en el hilo. Terminarla sigue siendo el «✓ Hecha» de al lado.
 * `size="lg"` es la versión del detalle de la tarea.
 */
export function TaskStatusControl({
  taskId,
  taskText,
  status,
  size = "sm",
}: {
  taskId: string;
  taskText: string;
  status: OpenTaskStatus;
  size?: "sm" | "lg";
}) {
  const [open, setOpen] = useState(false);
  const chip =
    size === "lg"
      ? "min-h-11 px-4 text-sm"
      : "min-h-7 px-2.5 text-xs";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Estado: ${TASK_STATUS_LABELS[status]}. Cambiar estado`}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium transition-opacity hover:opacity-80 ${chip} ${toneClasses[TASK_STATUS_TONES[status]]}`}
      >
        {TASK_STATUS_LABELS[status]}
        <span aria-hidden="true" className="text-[0.7em] opacity-70">
          ▾
        </span>
      </button>
      {open && <StatusPicker taskId={taskId} taskText={taskText} status={status} onClose={() => setOpen(false)} />}
    </>
  );
}

function StatusPicker({
  taskId,
  taskText,
  status,
  onClose,
}: {
  taskId: string;
  taskText: string;
  status: OpenTaskStatus;
  onClose: () => void;
}) {
  const draftKey = `andes:task-blocked:${taskId}`;
  const [step, setStep] = useState<"menu" | "blocked">("menu");
  const [reason, setReason] = useState(() => readDraft(draftKey));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(to: OpenTaskStatus, text: string) {
    setError(null);
    startTransition(async () => {
      const result = await changeTaskStatus(taskId, to, text);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (to === "blocked") writeDraft(draftKey, "");
      onClose();
    });
  }

  return (
    <Modal open onClose={pending ? undefined : onClose} title={step === "blocked" ? "¿Por qué está bloqueada?" : "Estado de la tarea"} className="max-w-sm">
      <div className="flex flex-col gap-3">
        <p className="line-clamp-2 text-sm text-foreground/60">{taskText}</p>
        {step === "menu" ? (
          <ul className="flex flex-col gap-2">
            {OPEN_TASK_STATUSES.map((s) => {
              const current = s === status;
              return (
                <li key={s}>
                  <button
                    type="button"
                    disabled={current || pending}
                    onClick={() => (s === "blocked" ? setStep("blocked") : submit(s, ""))}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      current ? "border-foreground/40 bg-foreground/[0.05]" : "border-foreground/15 hover:bg-foreground/[0.04]"
                    } disabled:cursor-default`}
                  >
                    <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${DOT[s]}`} />
                    <span className="flex-1">
                      <span className="block text-sm font-semibold">{TASK_STATUS_LABELS[s]}</span>
                      <span className="block text-xs text-foreground/60">{HINT[s]}</span>
                    </span>
                    {current && <span className="text-xs font-medium text-foreground/50">Actual</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit("blocked", reason);
            }}
          >
            <div {...(reason.trim() ? { [HOLD_REFRESH_ATTR]: "1" } : {})}>
              <TextareaField
                id={`blocked-reason-${taskId}`}
                label="Motivo"
                hint="Queda como devolución en la tarea: lo ven todos."
                value={reason}
                maxLength={TASK_COMMENT_MAX}
                required
                autoFocus
                onChange={(e) => {
                  setReason(e.target.value);
                  writeDraft(draftKey, e.target.value);
                }}
              />
            </div>
            <FormError>{error}</FormError>
            <Button type="submit" variant="danger" disabled={pending || !reason.trim()} className="w-full">
              {pending ? "Guardando…" : "Marcar bloqueada"}
            </Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setStep("menu")} className="w-full">
              Volver
            </Button>
          </form>
        )}
        {step === "menu" && <FormError>{error}</FormError>}
        {step === "menu" && pending && <p className="text-xs text-foreground/50">Guardando…</p>}
      </div>
    </Modal>
  );
}
