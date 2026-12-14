"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/fields";
import { HOLD_REFRESH_ATTR } from "@/components/auto-refresh";
import { addTaskComment } from "@/app/(app)/tasks/actions";
import { readDraft, writeDraft } from "@/lib/client/local-draft";
import { formatDateTime } from "@/lib/datetime";
import { statusChangeLine, TASK_COMMENT_MAX } from "@/lib/task-status";
import type { TaskCommentView } from "@/lib/tasks";

/**
 * Hilo de una tarea (v227): devoluciones escritas a mano y una línea por cada
 * cambio de estado (con el motivo, si pasó a bloqueada). Lo ven todos; nada se
 * edita ni se borra. El cuadro de abajo guarda el borrador en el navegador y
 * frena la recarga automática mientras tiene texto.
 */
export function TaskThread({ taskId, comments }: { taskId: string; comments: TaskCommentView[] }) {
  const draftKey = `andes:task-comment:${taskId}`;
  const [text, setText] = useState(() => readDraft(draftKey));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function send() {
    if (!text.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await addTaskComment(taskId, text);
      if (result.error) {
        setError(result.error);
        return;
      }
      setText("");
      writeDraft(draftKey, "");
    });
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`thread-${taskId}`}>
      <h3 id={`thread-${taskId}`} className="text-xs font-semibold uppercase tracking-wide text-foreground/50">
        Devoluciones
      </h3>
      {comments.length === 0 ? (
        <p className="text-sm text-foreground/50">Todavía no hay devoluciones.</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {comments.map((c) =>
            c.kind === "comment" ? (
              <li key={c.id} className="rounded-lg bg-foreground/[0.04] px-3 py-2">
                <p className="text-xs text-foreground/60">
                  <span className="font-semibold text-foreground/80">{c.authorName}</span> · {formatDateTime(c.createdAt)}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{c.text}</p>
              </li>
            ) : (
              <li key={c.id} className="flex flex-col gap-1 px-1 text-xs text-foreground/55">
                <p>
                  <span className="font-medium text-foreground/70">{c.authorName}</span> {statusChangeLine(c.fromStatus, c.toStatus)} ·{" "}
                  {formatDateTime(c.createdAt)}
                </p>
                {c.text && (
                  <p className="whitespace-pre-wrap break-words rounded-lg border-l-2 border-red-500/60 bg-red-500/[0.05] px-3 py-1.5 text-sm text-foreground/85">
                    {c.text}
                  </p>
                )}
              </li>
            ),
          )}
        </ol>
      )}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div {...(text.trim() ? { [HOLD_REFRESH_ATTR]: "1" } : {})}>
          <label htmlFor={`comment-${taskId}`} className="sr-only">
            Escribir una devolución
          </label>
          <textarea
            id={`comment-${taskId}`}
            rows={2}
            value={text}
            maxLength={TASK_COMMENT_MAX}
            placeholder="Escribí una devolución para el equipo…"
            onChange={(e) => {
              setText(e.target.value);
              writeDraft(draftKey, e.target.value);
            }}
            className="min-h-[4.5rem] w-full rounded-lg border border-foreground/15 bg-transparent p-3 text-base outline-none focus:border-foreground/40"
          />
        </div>
        <FormError>{error}</FormError>
        <Button type="submit" variant="secondary" disabled={pending || !text.trim()} className="w-full">
          {pending ? "Enviando…" : "Enviar devolución"}
        </Button>
      </form>
    </section>
  );
}
