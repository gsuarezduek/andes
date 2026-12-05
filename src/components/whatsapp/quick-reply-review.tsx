"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/fields";
import { applyFixedAmounts, type FixedAmountReviewItem } from "@/app/(app)/whatsapp/quick-reply-actions";
import type { QuickReplyOption } from "@/lib/whatsapp/quick-replies";
import type { FixedAmountProposal, TemplateContext } from "@/lib/whatsapp/template-vars";

const proposalId = (replyId: string, p: FixedAmountProposal) => `${replyId}:${p.start}`;

/** Plantilla con cada monto detectado subrayado, para ver de qué se habla. */
function HighlightedText({ text, proposals }: { text: string; proposals: FixedAmountProposal[] }) {
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const p of proposals) {
    if (p.start > last) parts.push({ text: text.slice(last, p.start), hit: false });
    parts.push({ text: text.slice(p.start, p.end), hit: true });
    last = p.end;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return (
    <p className="whitespace-pre-wrap break-words text-foreground/70">
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className="rounded bg-amber-400/30 px-0.5 text-foreground">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  );
}

/**
 * Revisión de los montos escritos a mano en las plantillas: para cada uno,
 * la variable que hoy vale lo mismo (preseleccionada) o "Dejar como está".
 * Nada cambia hasta "Aplicar"; la persona aprueba uno por uno.
 */
export function FixedAmountReview({
  items,
  context,
  onDone,
  onCancel,
}: {
  items: FixedAmountReviewItem[];
  context: TemplateContext;
  onDone: (result: { replies?: QuickReplyOption[]; notice?: string }) => void;
  onCancel: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.flatMap((it) => it.proposals.map((p) => [proposalId(it.replyId, p), p.suggested ?? ""]))),
  );
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const byKey = new Map(context.variables.map((v) => [v.key, v]));
  const selected = Object.values(choices).filter(Boolean).length;

  function apply() {
    setError(undefined);
    const changes = items
      .map((it) => ({
        replyId: it.replyId,
        text: it.text,
        replacements: it.proposals.flatMap((p) => {
          const key = choices[proposalId(it.replyId, p)];
          return key ? [{ start: p.start, original: p.original, key }] : [];
        }),
      }))
      .filter((c) => c.replacements.length > 0);
    start(async () => {
      const result = await applyFixedAmounts(changes).catch(() => ({ error: "Sin conexión. Probá de nuevo.", replies: undefined, applied: 0, skipped: [] }));
      if (result.error) {
        setError(result.error);
        return;
      }
      const skipped = result.skipped?.length ? ` No se tocaron ${result.skipped.map((s) => `/${s}`).join(", ")} porque alguien las editó mientras tanto.` : "";
      onDone({ replies: result.replies, notice: `Listo: ${result.applied ?? 0} montos pasaron a ser datos automáticos.${skipped}` });
    });
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-foreground/70">No hay montos fijos: todas las plantillas ya usan datos automáticos o no tienen importes.</p>
        <Button type="button" variant="secondary" className="self-end" onClick={onCancel}>
          Volver
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-xs text-foreground/50">
        Se encontraron importes escritos a mano. Para cada uno se propone el dato que hoy vale lo mismo (con los precios de hoy). Elegí
        «Dejar como está» para no tocarlo. Nada cambia hasta que apliques.
      </p>
      <ul className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        {items.map((it) => (
          <li key={it.replyId} className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
            <p className="font-medium">/{it.shortcut}</p>
            <HighlightedText text={it.text} proposals={it.proposals} />
            {it.proposals.map((p) => {
              const id = proposalId(it.replyId, p);
              const choice = choices[id] ?? "";
              const chosen = choice ? byKey.get(choice) : undefined;
              const others = context.variables.filter(
                (v) => !p.candidates.includes(v.key) && (p.kind === "legacy" || v.kind === p.kind),
              );
              return (
                <div key={id} className="flex flex-col gap-1 rounded-md bg-foreground/5 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{p.original}</span>
                    <span className="text-foreground/40">→</span>
                    <select
                      value={choice}
                      onChange={(e) => setChoices((c) => ({ ...c, [id]: e.target.value }))}
                      aria-label={`Reemplazo para ${p.original}`}
                      className="h-9 min-w-0 max-w-full flex-1 rounded-lg border border-foreground/15 bg-background px-2 text-sm"
                    >
                      <option value="">Dejar como está</option>
                      {p.candidates.length > 0 ? (
                        <optgroup label="Coinciden con el valor actual">
                          {p.candidates.map((key) => (
                            <option key={key} value={key}>
                              {byKey.get(key)?.label ?? key}: {byKey.get(key)?.value}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {others.length > 0 ? (
                        <optgroup label="Otros datos">
                          {others.map((v) => (
                            <option key={v.key} value={v.key}>
                              {v.label}: {v.value ?? "sin valor"}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </div>
                  <p className="text-xs text-foreground/50">
                    {p.kind === "legacy"
                      ? "Dato del formato viejo: se pasa al nuevo."
                      : p.candidates.length === 0
                        ? "No coincide con ningún valor de hoy (¿precio viejo?). Elegí el dato a mano si corresponde."
                        : p.suggested == null
                          ? "Varios datos valen lo mismo: elegí cuál es."
                          : null}
                    {chosen ? ` Quedaría ${`{{${chosen.key}}}`} = ${chosen.value ?? "sin valor"}.` : ""}
                  </p>
                </div>
              );
            })}
          </li>
        ))}
      </ul>
      <FormError>{error}</FormError>
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button type="button" onClick={apply} disabled={pending || selected === 0}>
          {pending ? "Aplicando…" : `Aplicar ${selected} ${selected === 1 ? "cambio" : "cambios"}`}
        </Button>
      </div>
    </div>
  );
}
