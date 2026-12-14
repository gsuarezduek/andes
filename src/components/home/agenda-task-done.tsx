"use client";

import { useFormStatus } from "react-dom";
import { completeTask } from "@/app/(app)/tasks/actions";
import { TASK_DONE_BUTTON_CLASS, TASK_DONE_TITLE } from "@/components/home/task-done-button";

function SubmitDone() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      title={TASK_DONE_TITLE}
      className={TASK_DONE_BUTTON_CLASS}
    >
      <span aria-hidden="true">✓</span>
      {pending ? "Marcando…" : "Hecha"}
    </button>
  );
}

/**
 * "Hecha" de una tarea en la Agenda. Sin el lock compartido de HomeTaskList:
 * acá la tarea completada no desaparece ni reordena la lista (queda tachada
 * en su lugar), así que un segundo click no puede caer sobre otra fila.
 */
export function AgendaTaskDone({ taskId }: { taskId: string }) {
  return (
    <form action={completeTask.bind(null, taskId)}>
      <SubmitDone />
    </form>
  );
}
