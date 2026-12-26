"use client";

import { useState, type ChangeEvent, type MouseEvent, type ReactNode, type WheelEvent } from "react";
import { CalendarIcon } from "@/components/ui/icons";
import { digitsToDisplay, digitsToIso, isoToDigits } from "@/lib/date-mask";
import type { ComponentProps } from "react";

const inputBase =
  "h-11 w-full rounded-lg border border-foreground/15 bg-transparent px-3 text-base outline-none focus:border-foreground/40";
const inputErrorClass = "border-red-500/60 focus:border-red-500";

/**
 * Estilo compacto para controles SIN label visible (filtros de un listado:
 * estado, orden, búsqueda por usuario, etc.) — no son TextField/SelectField
 * porque esos siempre muestran un label arriba, y un filtro inline no lo
 * necesita. Antes cada pantalla de filtros repetía este mismo className a
 * mano; ahora es una sola fuente.
 */
export const compactControlClass =
  "h-10 rounded-lg border border-foreground/15 bg-transparent px-2 text-sm outline-none focus:border-foreground/40";

function FieldShell({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-foreground/80">{label}</span>
      {children}
      {error ? (
        <span className="text-xs font-medium text-red-600 dark:text-red-400">{error}</span>
      ) : hint ? (
        <span className="text-xs text-foreground/50">{hint}</span>
      ) : null}
    </label>
  );
}

// El browser cambia el valor de un <input type="number"> enfocado al girar
// la rueda del mouse encima — un usuario que solo quiere scrollear la
// página termina modificando un monto sin darse cuenta. Sacarle el foco al
// input en el primer evento de wheel evita el cambio de valor sin bloquear
// el scroll de la página (que sigue funcionando normal una vez desenfocado).
function blurOnWheel(e: WheelEvent<HTMLInputElement>) {
  e.currentTarget.blur();
}

export function TextField({
  label,
  hint,
  error,
  id,
  className = "",
  prefix,
  suffix,
  ...props
}: ComponentProps<"input"> & {
  label: string;
  hint?: ReactNode;
  error?: string;
  id: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
}) {
  const onWheel = props.type === "number" ? blurOnWheel : undefined;
  // El padding-izquierdo tiene que crecer con el ancho del prefijo ("$" vs.
  // "US$") o el texto tipeado queda superpuesto con el símbolo.
  const prefixLength = typeof prefix === "string" ? prefix.length : 1;
  const prefixPad = prefixLength >= 3 ? "pl-12" : prefixLength === 2 ? "pl-9" : "pl-7";
  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      {prefix != null || suffix != null ? (
        <div className="relative">
          {prefix != null && (
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-foreground/50">
              {prefix}
            </span>
          )}
          <input
            id={id}
            name={id}
            aria-invalid={error ? true : undefined}
            className={`${inputBase} ${prefix != null ? prefixPad : ""} ${suffix != null ? "pr-10" : ""} ${error ? inputErrorClass : ""} ${className}`}
            onWheel={onWheel}
            {...props}
          />
          {suffix != null && (
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-foreground/50">
              {suffix}
            </span>
          )}
        </div>
      ) : (
        <input
          id={id}
          name={id}
          aria-invalid={error ? true : undefined}
          className={`${inputBase} ${error ? inputErrorClass : ""} ${className}`}
          onWheel={onWheel}
          {...props}
        />
      )}
    </FieldShell>
  );
}

/**
 * Fecha con máscara DD/MM/AAAA y teclado numérico, en vez de
 * `<input type="date">` nativo — en iOS Safari ese input solo se opera con
 * el selector tipo "rueda" al tocarlo, no se puede tipear directamente (lo
 * que se percibe como "no me deja escribir la fecha").
 *
 * El valor expuesto hacia afuera sigue siendo un string ISO "YYYY-MM-DD" (o
 * "" si está vacío/incompleto) — mismo contrato que ya esperaban el resto de
 * los componentes y las server actions.
 */
export function DateField({
  label,
  hint,
  error,
  id,
  value,
  onChange,
  className = "",
}: {
  label: string;
  hint?: string;
  error?: string;
  id: string;
  value: string;
  onChange: (isoValue: string) => void;
  className?: string;
}) {
  const [digits, setDigits] = useState(() => isoToDigits(value));

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const newDigits = e.target.value.replace(/\D/g, "").slice(0, 8);
    setDigits(newDigits);
    onChange(digitsToIso(newDigits) ?? (newDigits.length === 0 ? "" : value));
  }

  // Calendario: un `<input type="date">` nativo invisible encima del ícono.
  // En el celular, tocarlo abre el selector del sistema; en la compu,
  // `showPicker()` abre el calendario (un click sobre el input no alcanza).
  // El campo de texto sigue siendo tipeable (por eso no es el input nativo).
  function handlePickerChange(e: ChangeEvent<HTMLInputElement>) {
    const iso = e.target.value;
    setDigits(isoToDigits(iso));
    onChange(iso);
  }

  function openPicker(e: MouseEvent<HTMLInputElement>) {
    try {
      e.currentTarget.showPicker();
    } catch {
      // Navegador sin showPicker o selector ya abierto: queda el comportamiento nativo.
    }
  }

  const pickerValue = digitsToIso(digits) ?? "";

  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      <div className="relative">
        <input
          id={id}
          name={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD/MM/AAAA"
          aria-invalid={error ? true : undefined}
          className={`${inputBase} pr-10 ${error ? inputErrorClass : ""} ${className}`}
          value={digitsToDisplay(digits)}
          onChange={handleChange}
        />
        <span className="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-center text-foreground/50">
          <CalendarIcon />
        </span>
        <input
          type="date"
          tabIndex={-1}
          aria-label={`${label}: elegir en el calendario`}
          className="absolute inset-y-0 right-0 w-10 cursor-pointer opacity-0"
          value={pickerValue}
          onChange={handlePickerChange}
          onClick={openPicker}
        />
      </div>
    </FieldShell>
  );
}

export function TextareaField({
  label,
  hint,
  error,
  id,
  className = "",
  ...props
}: ComponentProps<"textarea"> & { label: string; hint?: string; error?: string; id: string }) {
  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      <textarea
        id={id}
        name={id}
        rows={3}
        aria-invalid={error ? true : undefined}
        className={`min-h-[5rem] w-full rounded-lg border border-foreground/15 bg-transparent p-3 text-base outline-none focus:border-foreground/40 ${error ? inputErrorClass : ""} ${className}`}
        {...props}
      />
    </FieldShell>
  );
}

export function SelectField({
  label,
  hint,
  error,
  id,
  children,
  className = "",
  ...props
}: ComponentProps<"select"> & { label: string; hint?: string; error?: string; id: string }) {
  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      <select
        id={id}
        name={id}
        aria-invalid={error ? true : undefined}
        className={`${inputBase} ${error ? inputErrorClass : ""} ${className}`}
        {...props}
      >
        {children}
      </select>
    </FieldShell>
  );
}

/** Bloque de error de formulario, rojo, para mensajes de server actions. */
/** Aviso de error de un formulario. Se sacude al aparecer y cada vez que
 *  cambia el texto (la `key` lo vuelve a montar), para que se note (v287). */
export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p
      key={typeof children === "string" ? children : undefined}
      role="alert"
      className="andes-shake rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
    >
      {children}
    </p>
  );
}
