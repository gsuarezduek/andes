import { ViewTransition, type ReactElement } from "react";
import { ROW_REMOVAL } from "@/lib/client/row-removal";

/**
 * Fila de una lista que se va con un fundido y deja que las de abajo suban
 * suave en vez de saltar (v289). Solo anima en una transición marcada con
 * `markRowRemoval` (lo hace `ConfirmDeleteCard` solo); en cualquier otra
 * (navegar, refrescar, editar) no hace nada.
 *
 * El hijo tiene que ser un elemento del DOM (el `<li>` de la fila).
 * Estilos en `globals.css` (`row-exit`, `row-move`).
 */
export function RowTransition({ children }: { children: ReactElement }) {
  return (
    <ViewTransition
      default="none"
      enter="none"
      exit={{ [ROW_REMOVAL]: "row-exit", default: "none" }}
      update={{ [ROW_REMOVAL]: "row-move", default: "none" }}
    >
      {children}
    </ViewTransition>
  );
}
