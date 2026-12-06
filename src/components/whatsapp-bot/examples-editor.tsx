"use client";

import { useState } from "react";
import { TextareaField, TextField } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { AutosaveStatus } from "@/components/whatsapp-bot/autosave-status";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import { updateExamples } from "@/app/(app)/settings/whatsapp/bot/actions";

type Example = { question: string; answer: string };

export function ExamplesEditor({ examples: initial }: { examples: Example[] }) {
  const { pending, saved, run } = useAutosave();
  const [examples, setExamples] = useState<Example[]>(initial);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");

  const add = () => {
    if (!question.trim() || !answer.trim()) return;
    const next = [...examples, { question: question.trim(), answer: answer.trim() }];
    setExamples(next);
    setQuestion("");
    setAnswer("");
    run(() => updateExamples(next));
  };

  const [editing, setEditing] = useState<{ index: number; question: string; answer: string } | null>(null);

  const saveEdit = () => {
    if (!editing || !editing.question.trim() || !editing.answer.trim()) return;
    const next = examples.map((e, idx) =>
      idx === editing.index ? { question: editing.question.trim(), answer: editing.answer.trim() } : e,
    );
    setExamples(next);
    setEditing(null);
    run(() => updateExamples(next));
  };

  const remove = (i: number) => {
    setEditing(null);
    const next = examples.filter((_, idx) => idx !== i);
    setExamples(next);
    run(() => updateExamples(next));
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

      <div className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
        <TextField id="new-question" label="Pregunta del cliente" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <TextField id="new-answer" label="Cómo responderías" value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <Button type="button" variant="secondary" onClick={add} className="self-start">
          + Agregar ejemplo
        </Button>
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
                <TextareaField
                  id={`edit-answer-${i}`}
                  label="Cómo responderías"
                  rows={3}
                  value={editing.answer}
                  onChange={(ev) => setEditing({ ...editing, answer: ev.target.value })}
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
                <div className="min-w-0">
                  <p className="font-medium">{e.question}</p>
                  <p className="whitespace-pre-line text-foreground/60">{e.answer}</p>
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
