"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import { testBotPlayground, addPlaygroundExample, type PlaygroundResult } from "@/app/(app)/settings/whatsapp/bot/actions";
import type { TranscriptTurn } from "@/lib/whatsapp/bot/reply";
import { BOT_MODELS } from "@/lib/whatsapp/bot/models";
import { RELEVANT_EXAMPLES } from "@/lib/whatsapp/bot/example-selection";

type Turn = TranscriptTurn & {
  escalate?: boolean;
  outcome?: "none" | "client_accepted" | "awaiting_client";
  stats?: Pick<PlaygroundResult, "usage" | "seconds" | "examplesUsed" | "examplesTotal"> & { mode: "relevant" | "all" };
};

const fmt = (n: number) => n.toLocaleString("es-AR");

/** Demora y tokens de una respuesta de prueba, para comparar (v171). Entrada = sin caché + leída del caché + escrita al caché. */
function Stats({ stats }: { stats: NonNullable<Turn["stats"]> }) {
  const u = stats.usage;
  const [open, setOpen] = useState(false);
  if (!u) return null;
  const input = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  return (
    <div className="mt-1 max-w-[85%] text-xs text-foreground/50">
      <p>
        {stats.seconds} s · {fmt(input)} tokens de entrada ({fmt(u.cacheReadTokens)} del caché, {fmt(u.cacheWriteTokens)}{" "}
        guardados en caché) · {fmt(u.outputTokens)} de salida · {u.calls} {u.calls === 1 ? "llamado" : "llamados"}
      </p>
      <button type="button" onClick={() => setOpen(!open)} className="underline underline-offset-2">
        {stats.mode === "all" ? "Todos los ejemplos" : "Ejemplos usados"}: {stats.examplesUsed?.length ?? 0} de{" "}
        {stats.examplesTotal ?? 0}
      </button>
      {open ? (
        <ul className="mt-1 list-disc pl-4">
          {(stats.examplesUsed ?? []).map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const OUTCOME_LABEL: Record<string, string> = {
  client_accepted: "✅ Pasaría a \"A confirmar\"",
  awaiting_client: "🕒 Pasaría a \"Hacer seguimiento\"",
};

/** El mensaje del cliente que motivó esta respuesta — el turno "user" inmediato anterior. */
function questionFor(turns: Turn[], assistantIndex: number): string {
  for (let i = assistantIndex - 1; i >= 0; i--) {
    if (turns[i].role === "user") return turns[i].content;
  }
  return "";
}

function Feedback({ turns, index }: { turns: Turn[]; index: number }) {
  const { pending, saved, run } = useAutosave();
  const [editing, setEditing] = useState(false);
  const [correction, setCorrection] = useState(turns[index].content);
  const [error, setError] = useState<string | null>(null);
  const question = questionFor(turns, index);

  if (!question) return null;

  const addExample = (answer: string) =>
    run(async () => {
      setError(null);
      const result = await addPlaygroundExample(question, answer);
      if (result.error) setError(result.error);
      return result;
    });
  const errorLine = error ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p> : null;

  if (saved) {
    return <span className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">✓ Guardado como ejemplo</span>;
  }

  if (editing) {
    return (
      <div className="mt-1 flex w-full max-w-[85%] flex-col gap-1.5">
        <textarea
          value={correction}
          onChange={(e) => setCorrection(e.target.value)}
          rows={2}
          className="w-full resize-none rounded-lg border border-foreground/15 bg-transparent p-2 text-sm outline-none focus:border-foreground/40"
        />
        <div className="flex gap-2">
          <Button
            type="button"
            disabled={pending || !correction.trim()}
            onClick={() => addExample(correction)}
          >
            Guardar corrección
          </Button>
          <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
            Cancelar
          </Button>
        </div>
        {errorLine}
      </div>
    );
  }

  return (
    <div className="mt-1 flex flex-col">
      <div className="flex gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => addExample(turns[index].content)}
          className="text-xs text-foreground/50 hover:text-emerald-600 disabled:opacity-50 dark:hover:text-emerald-400"
        >
          ✓ Está bien
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setEditing(true)}
          className="text-xs text-foreground/50 hover:text-red-600 disabled:opacity-50 dark:hover:text-red-400"
        >
          ✗ Está mal
        </button>
      </div>
      {errorLine}
    </div>
  );
}

/**
 * Corre la config YA GUARDADA (personalidad/seguridad/ejemplos/documentos)
 * contra una conversación de prueba armada acá — no persiste ni manda nada
 * real por WhatsApp, pero sigue gastando tokens reales. Cada respuesta se
 * puede marcar como buena o corregir — ambas se guardan como Ejemplo, para
 * ir entrenando al bot con estas pruebas.
 */
export function Playground() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  // "" = el modelo guardado en Personalidad. Otro valor prueba ese modelo sin cambiar el del bot en vivo.
  const [model, setModel] = useState("");
  // "all" = todos los ejemplos en el prompt, como antes de v171: solo para comparar demora y tokens.
  const [examplesMode, setExamplesMode] = useState<"relevant" | "all">("relevant");
  const [pending, start] = useTransition();

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setError(null);
    const next: Turn[] = [...turns, { role: "user", content: text }];
    setTurns(next);
    setDraft("");
    start(async () => {
      const result = await testBotPlayground(
        next.map(({ role, content }) => ({ role, content })),
        model || undefined,
        examplesMode,
      );
      if (result.error) {
        setError(result.error);
        return;
      }
      setTurns([
        ...next,
        {
          role: "assistant",
          content: result.reply ?? "",
          escalate: result.escalate,
          outcome: result.outcome,
          stats: {
            usage: result.usage,
            seconds: result.seconds,
            examplesUsed: result.examplesUsed,
            examplesTotal: result.examplesTotal,
            mode: examplesMode,
          },
        },
      ]);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-foreground/60">
        Probá cómo respondería el bot ahora mismo, sin mandar nada real. Marcá cada respuesta como buena o corregila —
        queda guardada como Ejemplo para la próxima.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Probar con</span>
        <select
          value={model}
          onChange={(e) => setModel(e.target.value)}
          className="rounded-lg border border-foreground/15 bg-transparent p-2.5 text-base outline-none focus:border-foreground/40"
        >
          <option value="">El modelo guardado en Personalidad</option>
          {BOT_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-foreground/50">
          Sirve para comparar modelos antes de cambiarlo: no cambia el que usa el bot con los clientes.
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Ejemplos</span>
        <select
          value={examplesMode}
          onChange={(e) => setExamplesMode(e.target.value === "all" ? "all" : "relevant")}
          className="rounded-lg border border-foreground/15 bg-transparent p-2.5 text-base outline-none focus:border-foreground/40"
        >
          <option value="relevant">Los {RELEVANT_EXAMPLES} más parecidos (como el bot)</option>
          <option value="all">Todos, como antes (para comparar)</option>
        </select>
        <span className="text-xs text-foreground/50">
          Debajo de cada respuesta aparecen la demora y los tokens. El caché dura 5 minutos: la primera prueba después de
          un rato sale más cara y más lenta.
        </span>
      </label>
      <div className="flex min-h-[200px] flex-col gap-2 rounded-xl border border-foreground/10 p-3">
        {turns.length === 0 ? (
          <p className="text-sm text-foreground/40">Escribí como si fueras un cliente…</p>
        ) : (
          turns.map((t, i) => (
            <div key={i} className={`flex flex-col ${t.role === "user" ? "items-end" : "items-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                  t.role === "user" ? "bg-foreground text-background" : "bg-foreground/[0.06]"
                }`}
              >
                {t.content}
              </div>
              {t.escalate ? <span className="mt-1 text-xs text-amber-600 dark:text-amber-400">🚩 Esto pasaría a un humano</span> : null}
              {t.outcome && t.outcome !== "none" ? (
                <span className="mt-1 text-xs text-foreground/50">{OUTCOME_LABEL[t.outcome]}</span>
              ) : null}
              {t.role === "assistant" && t.stats ? <Stats stats={t.stats} /> : null}
              {t.role === "assistant" ? <Feedback turns={turns} index={i} /> : null}
            </div>
          ))
        )}
        {pending ? <p className="text-sm text-foreground/40">Pensando…</p> : null}
      </div>
      {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      <div className="flex items-end gap-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          rows={2}
          placeholder="Escribí un mensaje de prueba…"
          className="min-h-[2.5rem] w-full flex-1 resize-none rounded-lg border border-foreground/15 bg-transparent p-2.5 text-base outline-none focus:border-foreground/40"
        />
        <Button type="button" onClick={send} disabled={pending}>
          Enviar
        </Button>
      </div>
    </div>
  );
}
