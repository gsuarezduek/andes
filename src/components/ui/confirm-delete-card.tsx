import type { ReactNode } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextareaField } from "@/components/ui/fields";
import { RowTransition } from "@/components/ui/row-transition";
import { markRowRemoval } from "@/lib/client/row-removal";

/**
 * Tarjeta de confirmación de borrado in-place. Por defecto un <li>, para usar
 * dentro de un <ul> (reemplaza la fila mientras se confirma) — mismo patrón
 * que ya se repetía en MovementRow/SafeMovementRow, un solo lugar para el
 * estilo y el flujo. `as="div"` para usarla fuera de una lista (ej. dentro
 * de un modal, ver MovementRow).
 *
 * `requireNote` agrega un campo "Motivo" obligatorio (id `note` en el
 * FormData) para cuando el caller quiere dejar constancia de por qué se
 * eliminó (ver MovementRow, que lo guarda en el historial de ediciones).
 * `children` agrega campos extra al form (ej. un checkbox), antes de los
 * botones — ver el checkbox "Detener la repetición" de TaskRow.
 *
 * El borrado va marcado como «se borró una fila» (v289): la fila se va con un
 * fundido y las de abajo suben, si la lista envuelve sus filas en
 * `RowTransition` (esta tarjeta ya lo hace).
 */
export function ConfirmDeleteCard({
  message,
  action,
  onCancel,
  requireNote = false,
  as: Tag = "li",
  children,
  confirmLabel = "Sí, eliminar",
  pendingLabel = "Eliminando…",
  noteHint = "Por qué se elimina — queda en el historial",
  error,
}: {
  message: ReactNode;
  action: (formData: FormData) => void | Promise<void>;
  onCancel: () => void;
  requireNote?: boolean;
  as?: "li" | "div";
  children?: ReactNode;
  /** Para variantes como "Pedir eliminación" (ver MovementRow). */
  confirmLabel?: string;
  pendingLabel?: string;
  noteHint?: string;
  /** Error devuelto por la acción, se muestra arriba de los botones. */
  error?: string | null;
}) {
  return (
    <RowTransition>
    <Tag className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-3 text-sm">
      <p className="text-red-600">{message}</p>
      <form
        action={async (formData) => {
          markRowRemoval();
          await action(formData);
        }}
        className="mt-2 flex flex-col gap-2"
      >
        {requireNote && (
          <TextareaField id="note" label="Motivo" hint={noteHint} required rows={2} />
        )}
        {children}
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex items-center gap-3">
          <button type="button" onClick={onCancel} className="text-xs text-foreground/50">
            Volver
          </button>
          <SubmitButton pendingLabel={pendingLabel} variant="danger" className="ml-auto h-auto px-2.5 py-1 text-xs">
            {confirmLabel}
          </SubmitButton>
        </div>
      </form>
    </Tag>
    </RowTransition>
  );
}
