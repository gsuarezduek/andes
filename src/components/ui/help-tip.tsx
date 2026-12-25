"use client";

import { useId, useRef, type ReactNode } from "react";

const MARGIN = 8;
const GAP = 6;

/**
 * Botón `?` que abre una explicación corta en un popover (v284). Es la forma
 * de explicar qué es cada cosa sin sumar texto fijo a la pantalla: el párrafo
 * largo va acá adentro y lo lee el que lo necesita.
 *
 * Usa el popover nativo (`popover="auto"`): queda arriba de todo, se cierra
 * solo al tocar afuera o con Escape. La posición se calcula al abrir, pegada
 * al botón y sin salirse de la pantalla (375px incluido); si hay scroll, se
 * cierra para no quedar flotando lejos del botón.
 */
export function HelpTip({
  children,
  label = "¿Qué es esto?",
  className = "",
  trigger,
  triggerClassName,
  panelClassName = "w-80",
}: {
  children: ReactNode;
  /** Texto para lectores de pantalla y el tooltip del botón. */
  label?: string;
  className?: string;
  /** Contenido del botón en lugar del `?` (ej. «Leyenda» del Calendario). */
  trigger?: ReactNode;
  triggerClassName?: string;
  /** Ancho del popover (siempre acotado al ancho de la pantalla). */
  panelClassName?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLSpanElement>(null);
  const id = useId();

  function place() {
    const btn = buttonRef.current;
    const pop = popRef.current;
    if (!btn || !pop) return;
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const left = Math.min(Math.max(MARGIN, r.left + r.width / 2 - w / 2), window.innerWidth - w - MARGIN);
    const below = r.bottom + GAP;
    const top = below + h > window.innerHeight - MARGIN && r.top - GAP - h > MARGIN ? r.top - GAP - h : below;
    pop.style.left = `${Math.max(MARGIN, left)}px`;
    pop.style.top = `${top}px`;
  }

  function toggle() {
    const pop = popRef.current;
    if (!pop) return;
    if (pop.matches(":popover-open")) {
      pop.hidePopover();
      return;
    }
    pop.showPopover();
    place();
    const close = () => {
      if (pop.matches(":popover-open")) pop.hidePopover();
    };
    const onToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === "closed") {
        window.removeEventListener("scroll", close, true);
        window.removeEventListener("resize", close);
        pop.removeEventListener("toggle", onToggle);
      }
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    pop.addEventListener("toggle", onToggle);
  }

  return (
    <span className={`inline-flex align-middle ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={trigger ? undefined : label}
        aria-controls={id}
        title={trigger ? undefined : label}
        className={
          triggerClassName ??
          "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-foreground/20 text-[11px] font-semibold leading-none text-foreground/50 hover:border-foreground/40 hover:text-foreground/80 focus-visible:outline-2 focus-visible:outline-offset-2"
        }
      >
        {trigger ?? "?"}
      </button>
      <span
        ref={popRef}
        id={id}
        popover="auto"
        role={trigger ? "dialog" : "tooltip"}
        aria-label={trigger ? label : undefined}
        className={`fixed m-0 ${panelClassName} max-w-[calc(100vw-1rem)] rounded-lg border border-foreground/15 bg-background p-3 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-foreground/80 shadow-lg [&>*]:block [&>*+*]:mt-2`}
      >
        {children}
      </span>
    </span>
  );
}
