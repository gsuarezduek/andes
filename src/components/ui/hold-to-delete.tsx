"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { vibrate } from "@/lib/client/attention";

const HOLD_MS = 600;
const HINT_MS = 1800;

/**
 * Botón que borra solo si se lo mantiene apretado (v289): mientras se aprieta
 * se llena de rojo y al completarse vibra y borra. Un toque corto no borra:
 * muestra «Mantené apretado para quitar». Para quitar evidencia del wizard
 * (fotos, documentos, daños) sin un diálogo y sin borrar por un roce, parado
 * al lado del auto con una mano.
 *
 * Con teclado (Enter/Espacio, `detail === 0`) borra directo: ahí no hay roce.
 *
 * `className` lleva el aspecto y la posición del botón; si no lo posiciona
 * (`absolute`), se agrega `relative` para el relleno y el aviso.
 * `fillClassName`: color del relleno (rojo lleno por defecto; uno suave para
 * botones de texto rojo, si no el texto desaparece).
 */
export function HoldToDelete({
  onConfirm,
  children,
  className = "",
  fillClassName = "bg-red-600",
  label,
  hint = "Mantené apretado para quitar",
  hintAlign = "right",
  dataMarker,
}: {
  onConfirm: () => void;
  children: ReactNode;
  className?: string;
  fillClassName?: string;
  /** `aria-label` del botón. */
  label?: string;
  hint?: string;
  /** De qué lado del botón se alinea el aviso (para no salirse de la pantalla). */
  hintAlign?: "left" | "right" | "center";
  /** Para el croquis: marca el botón como marcador (no agrega un daño al tocarlo). */
  dataMarker?: boolean;
}) {
  const [holding, setHolding] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);
  const hintTimer = useRef<number | undefined>(undefined);
  const holdingRef = useRef(false);

  useEffect(
    () => () => {
      window.clearTimeout(holdTimer.current);
      window.clearTimeout(hintTimer.current);
    },
    [],
  );

  function start(e: React.PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    holdingRef.current = true;
    setHolding(true);
    setShowHint(false);
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      holdingRef.current = false;
      setHolding(false);
      vibrate(40);
      onConfirm();
    }, HOLD_MS);
  }

  function stop() {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    window.clearTimeout(holdTimer.current);
    setHolding(false);
    setShowHint(true);
    window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setShowHint(false), HINT_MS);
  }

  const positioned = /(^|\s)absolute(\s|$)/.test(className);
  const hintPosition =
    hintAlign === "left" ? "left-0" : hintAlign === "center" ? "left-1/2 -translate-x-1/2" : "right-0";

  return (
    <button
      type="button"
      aria-label={label}
      title={hint}
      data-marker={dataMarker ? "1" : undefined}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail === 0) onConfirm(); // teclado
      }}
      className={`${positioned ? "" : "relative"} touch-none select-none [-webkit-touch-callout:none] ${className}`}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
        <span
          className={`absolute inset-0 origin-left ${fillClassName}`}
          style={{
            transform: holding ? "scaleX(1)" : "scaleX(0)",
            transition: holding ? `transform ${HOLD_MS}ms linear` : "transform 150ms ease-out",
          }}
        />
      </span>
      <span className="relative inline-flex items-center justify-center" data-marker={dataMarker ? "1" : undefined}>
        {children}
      </span>
      {showHint && (
        <span
          role="status"
          className={`pointer-events-none absolute top-full z-20 mt-1 whitespace-nowrap rounded-md bg-black/85 px-2 py-1 text-[11px] font-medium text-white shadow ${hintPosition}`}
        >
          {hint}
        </span>
      )}
    </button>
  );
}
