"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState } from "react";
import { TextField } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { AutosaveStatus } from "@/components/whatsapp-bot/autosave-status";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import { updateExamples } from "@/app/(app)/settings/whatsapp/bot/actions";
import { MAX_BOT_EXAMPLES, RELEVANT_EXAMPLES, type BotExample as Example } from "@/lib/whatsapp/bot/example-selection";
import { fillTemplate, type TemplateContext } from "@/lib/whatsapp/template-vars";
import { HandWrittenAmounts, MissingValues, TemplateTextarea, VariableText } from "@/components/whatsapp/template-text";
import { BOT_MISSING_CONSEQUENCE } from "@/components/whatsapp-bot/policies-editor";

export function ExamplesEditor({ examples: initial, context }: { examples: Example[]; context: TemplateContext }) {
  const { pending, saved, run } = useAutosave();
  const [examples, setExamples] = useState<Example[]>(initial);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const full = examples.length >= MAX_BOT_EXAMPLES;

  /** Guarda la lista; si el servidor la rechaza, vuelve atrás y avisa en vez de perder el cambio al recargar. */
  const save = (next: Example[], onFail?: () => void) => {
    const prev = examples;
    setError(null);
    setExamples(next);
    run(async () => {
      const result = await updateExamples(next);
      if (result.error) {
        setExamples(prev);
        setError(result.error);
        onFail?.();
      }
      return result;
    });
  };

  const add = () => {
    const q = question.trim();
    const a = answer.trim();
    if (!q || !a) return;
    if (full) {
      setError(`Ya hay ${MAX_BOT_EXAMPLES} ejemplos, el máximo. Sacá o editá uno para agregar otro.`);
      return;
    }
    setQuestion("");
    setAnswer("");
    save([...examples, { question: q, answer: a }], () => {
      setQuestion(q);
      setAnswer(a);
    });
  };

  const [editing, setEditing] = useState<{ index: number; question: string; answer: string } | null>(null);

  const saveEdit = () => {
    if (!editing || !editing.question.trim() || !editing.answer.trim()) return;
    const next = examples.map((e, idx) =>
      idx === editing.index ? { question: editing.question.trim(), answer: editing.answer.trim() } : e,
    );
    setEditing(null);
    save(next);
  };

  const remove = (i: number) => {
    setEditing(null);
    save(examples.filter((_, idx) => idx !== i));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-foreground/60">
          Ejemplos de preguntas frecuentes y cómo responderlas — guían el tono, no son respuestas fijas para copiar
          literal. Se guardan solos.
        </p>
        <AutosaveStatus pending={pending} saved={saved} />
      </div>
      <p className="-mt-2 flex items-center gap-1.5 text-xs text-foreground/50">
        {examples.length} de {MAX_BOT_EXAMPLES}.
        <HelpTip>
          En cada respuesta el bot usa los {RELEVANT_EXAMPLES} más parecidos al mensaje del cliente; si ninguno se parece,
          los primeros de la lista. Los montos van con «Insertar dato» para que el bot use siempre el valor vigente.
        </HelpTip>
      </p>

      <div className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
        <TextField id="new-question" label="Pregunta del cliente" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <TemplateTextarea
          id="new-answer"
          label="Cómo responderías"
          value={answer}
          onChange={setAnswer}
          context={context}
          missingConsequence={BOT_MISSING_CONSEQUENCE}
        />
        <Button type="button" variant="secondary" onClick={add} disabled={full} className="self-start">
          + Agregar ejemplo
        </Button>
        {full && !error ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Llegaste al máximo de {MAX_BOT_EXAMPLES} ejemplos. Sacá o editá uno para agregar otro.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
      </div>

      {examples.length > 0 ? (
        <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
          {examples.map((e, i) =>
            editing?.index === i ? (
              <li key={`${e.question}-${i}`} className="flex flex-col gap-2 px-4 py-3 text-sm">
                <TextField
                  id={`edit-question-${i}`}
                  label="Pregunta del cliente"
                  value={editing.question}
                  onChange={(ev) => setEditing({ ...editing, question: ev.target.value })}
                />
                <TemplateTextarea
                  id={`edit-answer-${i}`}
                  label="Cómo responderías"
                  value={editing.answer}
                  onChange={(answer) => setEditing({ ...editing, answer })}
                  context={context}
                  missingConsequence={BOT_MISSING_CONSEQUENCE}
                />
                <div className="flex gap-2">
                  <Button type="button" onClick={saveEdit} disabled={!editing.question.trim() || !editing.answer.trim()}>
                    Guardar
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
                    Cancelar
                  </Button>
                </div>
              </li>
            ) : (
              <li key={`${e.question}-${i}`} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="font-medium">{e.question}</p>
                  <VariableText text={e.answer} context={context} className="text-foreground/60" />
                  <MissingValues text={fillTemplate(e.answer, context)} context={context} consequence={BOT_MISSING_CONSEQUENCE} />
                  <HandWrittenAmounts text={e.answer} context={context} />
                </div>
                <div className="flex shrink-0 gap-3">
                  <button
                    type="button"
                    onClick={() => setEditing({ index: i, question: e.question, answer: e.answer })}
                    className="text-xs text-foreground/50 hover:text-foreground"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    className="text-xs text-foreground/40 hover:text-red-600"
                  >
                    Sacar
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="text-sm text-foreground/50">Todavía no hay ejemplos cargados.</p>
      )}
    </div>
  );
}
