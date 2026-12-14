import type { ReactNode } from "react";
import { SectionTitle } from "@/components/ui/section-title";
import { SubmitButton } from "@/components/ui/submit-button";
import type { TaskStatus } from "@prisma/client";
import { formatDateTime } from "@/lib/datetime";
import { taskStatusLabels } from "@/lib/labels";
import { MentionTextarea, type MentionCandidate } from "@/components/mention-textarea";

type Note = {
  id: string;
  text: string;
  createdAt: Date;
  createdByName: string;
  resolvedByName?: string | null;
  resolvedAt?: Date | null;
  /** Si mencionar (@) a alguien generó una tarea para esa persona — solo en
   *  notas de reserva (ver `teamMembers`). `undefined` en notas de vehículo. */
  task?: { assignedToName: string | null; status: TaskStatus } | null;
};

/**
 * Mensajería de equipo sobre un vehículo o una reserva (distinta del campo
 * libre `notes` de la ficha del vehículo). Mismo componente para los dos —
 * antes eran dos copias idénticas salvo qué action llamaban.
 *
 * `teamMembers` es opcional: solo lo pasan las notas de reserva (ver
 * `rentals/[id]/page.tsx`) — con él, el textarea admite mencionar (@) a un
 * compañero, lo que convierte la nota en una tarea para esa persona (ver
 * `addRentalNote`). Sin `teamMembers` (notas de vehículo) el textarea queda
 * como siempre, sin autocompletado.
 *
 * `draftKey` (opcional, solo con `teamMembers`): guarda la nota a medio escribir
 * en el navegador (ver `MentionTextarea`).
 *
 * `footer` (opcional): contenido extra al pie, debajo de "Agregar nota" — la
 * reserva pone ahí su verificación compacta.
 */
export function TeamNotesSection({
  activeNotes,
  resolvedNotes,
  addNote,
  resolveNote,
  placeholder,
  teamMembers,
  draftKey,
  footer,
}: {
  activeNotes: Note[];
  resolvedNotes: Note[];
  addNote: (formData: FormData) => Promise<void>;
  resolveNote: (noteId: string) => (formData: FormData) => Promise<void>;
  placeholder: string;
  teamMembers?: MentionCandidate[];
  draftKey?: string;
  footer?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-foreground/10 p-4">
      <SectionTitle>Notas del equipo</SectionTitle>
      {activeNotes.length > 0 && (
        <ul className="flex flex-col gap-2">
          {activeNotes.map((n) => (
            <li
              key={n.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/[0.06] px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="whitespace-pre-wrap">{n.text}</p>
                <p className="mt-1 text-xs text-foreground/50">
                  {n.createdByName} · {formatDateTime(n.createdAt)}
                </p>
                {n.task && (
                  <p className="mt-1 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                    → Tarea para {n.task.assignedToName ?? "—"}
                    {n.task.status === "in_progress" || n.task.status === "blocked" ? ` · ${taskStatusLabels[n.task.status]}` : ""}
                  </p>
                )}
              </div>
              <form action={resolveNote(n.id)} className="shrink-0">
                <button className="text-xs font-medium text-emerald-600">Resolver</button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form action={addNote} className="flex flex-col gap-2 sm:flex-row sm:items-start">
        {teamMembers ? (
          <MentionTextarea candidates={teamMembers} rows={2} placeholder={placeholder} required draftKey={draftKey} />
        ) : (
          <textarea
            name="text"
            required
            rows={2}
            placeholder={placeholder}
            className="min-w-0 flex-1 rounded-lg border border-foreground/15 bg-transparent px-3 py-2 text-sm"
          />
        )}
        <SubmitButton pendingLabel="Agregando…">Agregar nota</SubmitButton>
      </form>
      {teamMembers && (
        <p className="text-xs text-foreground/40">
          Mencioná a alguien con @ para convertir la nota en una tarea para esa persona.
        </p>
      )}
      {footer && <div className="mt-1 border-t border-foreground/10 pt-3">{footer}</div>}
      {resolvedNotes.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-medium text-foreground/60">
            Historial de notas ({resolvedNotes.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {resolvedNotes.map((n) => (
              <li key={n.id} className="rounded-lg border border-foreground/10 px-3 py-2 text-sm">
                <p className="whitespace-pre-wrap text-foreground/70">{n.text}</p>
                <p className="mt-1 text-xs text-foreground/50">
                  {n.createdByName} · {formatDateTime(n.createdAt)}
                </p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  Resuelto por {n.resolvedByName ?? "—"} · {n.resolvedAt ? formatDateTime(n.resolvedAt) : ""}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
