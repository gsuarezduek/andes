"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Barra de pestañas simple (controlada por el padre) para partir una
 * pantalla larga en secciones más chicas — evita un solo scroll larguísimo
 * con mucho contenido en 375px. Salto libre (sin validación): son solo
 * agrupaciones visuales, no gatean nada. Usado tanto dentro de un paso del
 * wizard ("Condiciones", "Comparación") como en el detalle de la reserva.
 *
 * La pastilla de la pestaña activa se desliza de una a otra (v287). Hasta que
 * se ubica (HTML del servidor, antes de hidratar) el botón activo conserva su
 * fondo propio, así nunca queda el texto claro sobre fondo claro.
 */
export function TabBar({
  sections,
  active,
  onChange,
}: {
  sections: string[];
  active: number;
  onChange: (i: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const placedOnce = useRef(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    const pill = pillRef.current;
    if (!list || !pill) return;
    function place() {
      const btn = list?.querySelectorAll<HTMLElement>("[data-tab]")[active];
      if (!btn || !pill || !list) return;
      pill.style.width = `${btn.offsetWidth}px`;
      pill.style.height = `${btn.offsetHeight}px`;
      pill.style.transform = `translate(${btn.offsetLeft}px, ${btn.offsetTop}px)`;
      list.dataset.ready = "true";
    }
    if (placedOnce.current) {
      place();
      // Con muchas pestañas la barra scrollea: traer la activa a la vista.
      list.querySelectorAll<HTMLElement>("[data-tab]")[active]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else {
      // La primera vez, sin animación (si no, entra deslizándose desde la izquierda).
      pill.style.transition = "none";
      place();
      void pill.offsetWidth;
      pill.style.transition = "";
      placedOnce.current = true;
    }
    const observer = new ResizeObserver(place);
    observer.observe(list);
    return () => observer.disconnect();
  }, [active, sections.length]);

  return (
    <div ref={listRef} className="group/tabs relative -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      <span
        ref={pillRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 hidden rounded-full bg-foreground transition-[transform,width] duration-250 ease-out group-data-[ready=true]/tabs:block motion-reduce:transition-none"
      />
      {sections.map((label, i) => (
        <button
          key={label}
          type="button"
          data-tab
          onClick={() => onChange(i)}
          aria-current={i === active ? "step" : undefined}
          className={`relative shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
            i === active
              ? "border-transparent bg-foreground text-background group-data-[ready=true]/tabs:bg-transparent"
              : "border-foreground/15 text-foreground/60 hover:border-foreground/30"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Link "Siguiente sección →" al pie de cada sección (excepto la última). */
export function NextSectionLink({ onClick, label = "Siguiente sección" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="self-end text-sm font-medium text-foreground/70 underline">
      {label} →
    </button>
  );
}
