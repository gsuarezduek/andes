"use client";

import { useRef, type RefObject } from "react";

/** Cuánto hay que mover el mouse para que deje de ser un click. */
const DRAG_THRESHOLD_PX = 5;

/**
 * Desplazar un contenedor hacia los costados arrastrando con el mouse (v294):
 * en Windows no hay gesto horizontal como el del trackpad de Mac. Solo mouse:
 * con el dedo ya scrollea el navegador. Hasta `DRAG_THRESHOLD_PX` sigue siendo
 * un click normal; pasado eso, el click que dispara el navegador al soltar se
 * descarta, así arrastrar desde una barra o un día no abre ni marca nada.
 *
 * Los handlers se pueden poner en más de un elemento (el encabezado y el
 * cuerpo del Calendario mueven el mismo `scrollRef`). Mientras se arrastra, el
 * elemento lleva `data-dragging` para el cursor.
 */
export function useDragScroll(scrollRef: RefObject<HTMLElement | null>, onDragStart?: () => void) {
  const drag = useRef<{ startX: number; startLeft: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const finish = (e: React.PointerEvent<HTMLElement>) => {
    const moved = drag.current?.moved;
    drag.current = null;
    if (!moved) return;
    delete e.currentTarget.dataset.dragging;
    // El click llega justo después de soltar; pasado eso no se descarta más
    // (si no, se comería un Enter del teclado).
    setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  };

  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      // El contenido tapa todo el contenedor: si el target es el contenedor
      // mismo, se está agarrando su barra de desplazamiento.
      if (e.pointerType !== "mouse" || e.button !== 0 || e.target === e.currentTarget) return;
      if (!scrollRef.current) return;
      drag.current = { startX: e.clientX, startLeft: scrollRef.current.scrollLeft, moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || !scrollRef.current) return;
      // Se soltó el botón fuera del contenedor antes de empezar a arrastrar.
      if ((e.buttons & 1) === 0) return finish(e);
      const dx = e.clientX - d.startX;
      if (!d.moved) {
        if (Math.abs(dx) < DRAG_THRESHOLD_PX) return;
        d.moved = true;
        suppressClick.current = true;
        // Sigue el arrastre aunque el mouse salga del contenedor.
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.dragging = "true";
        onDragStart?.();
      }
      scrollRef.current.scrollLeft = d.startLeft - dx;
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // Las barras son links: sin esto el navegador arranca su propio arrastre.
    onDragStart: (e: React.DragEvent<HTMLElement>) => e.preventDefault(),
  };
}
