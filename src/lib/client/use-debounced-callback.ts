"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Para campos de texto: espera a que el usuario deje de tipear antes de disparar la acción.
 * La función devuelta es estable (no cambia en cada render) y siempre llama a
 * la última `fn`: hasta v249 cambiaba en cada render, y un efecto que
 * dependía de ella (el buscador de la bandeja) volvía a disparar en loop.
 */
export function useDebouncedCallback<A extends unknown[]>(fn: (...args: A) => void, delayMs: number) {
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  return useCallback(
    (...args: A) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => fnRef.current(...args), delayMs);
    },
    [delayMs],
  );
}
