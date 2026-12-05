"use client";

import { splitByMarkers, unresolvedMarkers, type TemplateContext } from "@/lib/whatsapp/template-vars";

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
export function MissingValues({ text, context }: { text: string; context: TemplateContext }) {
  const missing = unresolvedMarkers(text, context);
  const unique = [...new Map(missing.map((m) => [m.key, m])).values()];
  if (unique.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-xs text-red-700 dark:text-red-400">
      {unique.map((m) => (
        <li key={m.key}>
          <span className="font-medium">{`{{${m.key}}}`}</span>: {m.reason}. No se puede enviar así.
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
