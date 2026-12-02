/**
 * Orden de los competidores (v139). Pura, testeada en `__tests__/ordering.test.ts`.
 *
 * La lista se muestra activos primero y, dentro de cada grupo, por `ordering`.
 * Subir/bajar intercambia con el vecino del MISMO grupo (un activo no pasa
 * debajo de un inactivo) y devuelve el `ordering` nuevo de todos (1..n), así
 * la numeración queda siempre prolija aunque haya empates viejos.
 */
export type OrderedCompetitor = { id: string; active: boolean };

export function moveInOrder(
  list: OrderedCompetitor[],
  id: string,
  direction: "up" | "down",
): { id: string; ordering: number }[] | null {
  const i = list.findIndex((c) => c.id === id);
  if (i === -1) return null;
  const j = direction === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= list.length || list[j].active !== list[i].active) return null;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next.map((c, k) => ({ id: c.id, ordering: k + 1 }));
}

/** ¿Se puede subir/bajar el de la posición `i`? (para deshabilitar las flechas). */
export function canMove(list: OrderedCompetitor[], i: number): { up: boolean; down: boolean } {
  return {
    up: i > 0 && list[i - 1].active === list[i].active,
    down: i < list.length - 1 && list[i + 1].active === list[i].active,
  };
}
