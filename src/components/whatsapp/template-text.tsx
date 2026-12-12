"use client";

import { useRef, type ReactNode } from "react";
import { TextareaField } from "@/components/ui/fields";
import {
  detectFixedAmounts,
  fillTemplate,
  findMarkers,
  splitByMarkers,
  unresolvedMarkers,
  upgradeLegacyMarkers,
  type TemplateContext,
} from "@/lib/whatsapp/template-vars";

/** Texto con los `{{datos}}` que quedaron sin valor pintados en rojo. */
export function MarkedText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <p className={`whitespace-pre-wrap break-words ${className}`}>
      {splitByMarkers(text).map((part, i) =>
        part.marker ? (
          <mark key={i} className="rounded bg-red-500/15 px-0.5 font-medium text-red-700 dark:text-red-400">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  );
}

/** Lista en rojo de los datos sin valor y por qué. Nada si están todos. */
export function MissingValues({
  text,
  context,
  consequence = "No se puede enviar así.",
}: {
  text: string;
  context: TemplateContext;
  consequence?: string;
}) {
  const missing = unresolvedMarkers(text, context);
  const unique = [...new Map(missing.map((m) => [m.key, m])).values()];
  if (unique.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-xs text-red-700 dark:text-red-400">
      {unique.map((m) => (
        <li key={m.key}>
          <span className="font-medium">{`{{${m.key}}}`}</span>: {m.reason}. {consequence}
        </li>
      ))}
    </ul>
  );
}

/** "2027-01-12" → "12/01/2027", sin pasar por Date (fecha pura). */
const formatDateKey = (key: string) => key.split("-").reverse().join("/");

/** "Precios del 12/01/2027 (fecha de la consulta)" o "de hoy". */
export function PriceDateNote({ context }: { context: TemplateContext }) {
  if (!context.priceDate) return null;
  return (
    <span>
      Precios del {formatDateKey(context.priceDate)} {context.priceDateFromInquiry ? "(fecha de retiro de la consulta)" : "(hoy)"}.
    </span>
  );
}

/** Selector "Insertar dato": agrupado como el editor, con el valor de hoy al lado. */
export function VariablePicker({ context, onInsert }: { context: TemplateContext; onInsert: (marker: string) => void }) {
  const groups = [...new Set(context.variables.map((v) => v.group))];
  return (
    <select
      value=""
      onChange={(e) => {
        if (e.target.value) onInsert(`{{${e.target.value}}}`);
      }}
      aria-label="Insertar dato"
      className="h-9 max-w-full self-start rounded-lg border border-foreground/15 bg-background px-2 text-sm"
    >
      <option value="">＋ Insertar dato…</option>
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {context.variables
            .filter((v) => v.group === g)
            .map((v) => (
              <option key={v.key} value={v.key}>
                {v.label}: {v.value ?? "sin valor"}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

/**
 * Campo de texto con «Insertar dato» en el cursor y la vista previa con los
 * valores de hoy (lo que sin valor queda en rojo). Plantillas rápidas y bot.
 */
export function TemplateTextarea({
  id,
  label,
  value,
  onChange,
  context,
  rows = 3,
  placeholder,
  required,
  missingConsequence,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  context: TemplateContext;
  rows?: number;
  placeholder?: string;
  required?: boolean;
  /** Qué pasa con un dato sin valor (default: no se puede enviar). */
  missingConsequence?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function insert(marker: string) {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + marker + value.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + marker.length, start + marker.length);
    });
  }

  const preview = fillTemplate(value, context);
  return (
    <>
      <TextareaField
        ref={ref}
        id={id}
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        rows={rows}
      />
      {context.variables.length > 0 ? <VariablePicker context={context} onInsert={insert} /> : null}
      {value.includes("{") ? (
        <div className="rounded-lg bg-foreground/5 p-2 text-sm">
          <p className="mb-1 text-xs font-medium text-foreground/50">Vista previa</p>
          <MarkedText text={preview} className="text-foreground/80" />
          <div className="mt-1">
            <MissingValues text={preview} context={context} consequence={missingConsequence} />
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * Texto guardado con cada `{{dato}}` mostrado con su valor de hoy (resaltado,
 * con el marcador al pasar el mouse) y los que no tienen valor en rojo.
 */
export function VariableText({ text, context, className = "" }: { text: string; context: TemplateContext; className?: string }) {
  const source = upgradeLegacyMarkers(text);
  const byKey = new Map(context.variables.map((v) => [v.key, v]));
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of findMarkers(source)) {
    if (m.start > last) parts.push(<span key={`t${last}`}>{source.slice(last, m.start)}</span>);
    const value = byKey.get(m.key)?.value;
    parts.push(
      value != null ? (
        <mark key={`m${m.start}`} title={m.raw} className="rounded bg-sky-500/15 px-0.5 text-inherit">
          {value}
        </mark>
      ) : (
        <mark key={`m${m.start}`} className="rounded bg-red-500/15 px-0.5 font-medium text-red-700 dark:text-red-400">
          {m.raw}
        </mark>
      ),
    );
    last = m.end;
  }
  if (last < source.length) parts.push(<span key={`t${last}`}>{source.slice(last)}</span>);
  return <p className={`whitespace-pre-wrap break-words ${className}`}>{parts}</p>;
}

/**
 * Montos en pesos escritos a mano (no como `{{dato}}`): quedan viejos cuando
 * cambia la configuración. Aviso en ámbar, con la variable que hoy vale lo mismo si la hay.
 */
export function HandWrittenAmounts({ text, context }: { text: string; context: TemplateContext }) {
  const found = detectFixedAmounts(text, context).filter((p) => p.kind === "money");
  if (found.length === 0) return null;
  const amounts = [...new Set(found.map((p) => p.original.trim()))];
  const suggestions = [...new Set(found.map((p) => p.suggested).filter((k): k is string => k != null))];
  return (
    <p className="text-xs text-amber-700 dark:text-amber-400">
      Monto escrito a mano: {amounts.join(", ")}. Si sale de Configuración, reemplazalo con «Insertar dato» para que se
      actualice solo
      {suggestions.length > 0 ? <> (hoy coincide con {suggestions.map((k) => `{{${k}}}`).join(", ")})</> : null}.
    </p>
  );
}
