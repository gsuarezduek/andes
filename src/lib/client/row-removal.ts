import { addTransitionType } from "react";

/**
 * Tipo de transición de «se borró una fila» (v289). Solo las transiciones con
 * este tipo animan las filas (`RowTransition`): navegar, el auto-refresco o
 * editar algo no mueven nada.
 */
export const ROW_REMOVAL = "row-removal";

/**
 * Llamar dentro de la transición que borra (el `action` de un `<form>`, un
 * `startTransition`), antes del primer `await`.
 */
export function markRowRemoval() {
  addTransitionType(ROW_REMOVAL);
}
