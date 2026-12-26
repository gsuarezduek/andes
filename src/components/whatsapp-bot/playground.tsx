"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useAutosave } from "@/components/whatsapp-bot/use-autosave";
import {
  testBotPlayground,
  addPlaygroundExample,
  analyzePlaygroundAttachment,
  type PlaygroundResult,
  type PlaygroundTurn,
} from "@/app/(app)/settings/whatsapp/bot/actions";
import { locationText, UNSUPPORTED_TEXT } from "@/lib/whatsapp/special-messages";
import { BOT_MODELS } from "@/lib/whatsapp/bot/models";
import { RELEVANT_EXAMPLES } from "@/lib/whatsapp/bot/example-selection";

type Turn = PlaygroundTurn & {
  /** Lo que haría con el adjunto en un chat real (nota interna y etiquetas), sin hacerlo. */
  attachment?: { note: string | null; labels: string[] };
  escalate?: boolean;
  escalateReason?: string | null;
  outcome?: "none" | "client_accepted" | "awaiting_client";
  /** Estado al que pasaría el chat con esta respuesta (reglas Cotizado y A confirmar). */
  statusPreview?: string | null;
  /** Respuesta directa al comprobante, sin modelo. */
  direct?: boolean;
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

const FOLLOW_UP_LABEL = "🕒 Se prendería la alerta \"Hacer seguimiento\"";

/** Las tres formas en que llega una ubicación por WhatsApp, con el mismo texto que guarda el webhook. */
const LOCATIONS: { label: string; text: string }[] = [
  {
    label: "Pin con dirección",
    text: locationText({ latitude: -32.8895, longitude: -68.8458, name: "Hotel Diplomatic", address: "Belgrano 1041, Mendoza" }),
  },
  { label: "Solo el pin", text: locationText({ latitude: -32.8895, longitude: -68.8458 }) },
  { label: "En tiempo real", text: UNSUPPORTED_TEXT },
];

const ATTACH_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

/** Lo que leyó la IA del adjunto y lo que haría en un chat real. */
function AttachmentEffects({ media, effects }: { media: Turn["media"]; effects: NonNullable<Turn["attachment"]> }) {
  const analysis = media?.analysis as { readable?: boolean; description?: string } | undefined;
  return (
    <div className="mt-1 flex max-w-[85%] flex-col gap-0.5 text-right text-xs text-foreground/50">
      <p>{analysis?.readable ? `Leído: ${analysis.description}` : "⚠ No se pudo leer el archivo"}</p>
      {effects.note ? <p>📝 Nota interna: {effects.note}</p> : null}
      {effects.labels.length > 0 ? <p>🏷 {effects.labels.join(" · ")}</p> : null}
    </div>
  );
}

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
  // Total de una reserva simulada, para comparar el monto de un comprobante.
  const [total, setTotal] = useState("");
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const ask = (next: Turn[]) => {
    setTurns(next);
    start(async () => {
      const result = await testBotPlayground(
        next.map(({ role, content, media }) => ({ role, content, media })),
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
          escalateReason: result.escalateReason,
          outcome: result.outcome,
          statusPreview: result.statusPreview,
          direct: result.direct,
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

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setError(null);
    setDraft("");
    ask([...turns, { role: "user", content: text }]);
  };

  const sendLocation = (text: string) => {
    setError(null);
    ask([...turns, { role: "user", content: text }]);
  };

  const attach = (file: File) => {
    setError(null);
    const caption = draft.trim();
    const form = new FormData();
    form.set("file", file);
    form.set("caption", caption);
    form.set("model", model);
    form.set("total", total);
    start(async () => {
      const read = await analyzePlaygroundAttachment(form);
      if (read.error || !read.media) {
        setError(read.error ?? "No se pudo leer el archivo.");
        return;
      }
      setDraft("");
      ask([
        ...turns,
        { role: "user", content: caption, media: read.media, attachment: { note: read.note ?? null, labels: read.labels ?? [] } },
      ]);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-1.5 text-sm text-foreground/60">
        Probá cómo respondería el bot, sin mandar nada real.
        <HelpTip>Marcá cada respuesta como buena o corregila: queda guardada como Ejemplo para la próxima.</HelpTip>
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
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Total de la reserva simulada (opcional)</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={total}
          onChange={(e) => setTotal(e.target.value)}
          placeholder="Ej.: 350000"
          className="max-w-[12rem] rounded-lg border border-foreground/15 bg-transparent p-2.5 text-base outline-none focus:border-foreground/40"
        />
        <span className="text-xs text-foreground/50">
          Contra este total (y la seña configurada en Etiquetas) se compara el monto de un comprobante adjunto. Vacío = sin
          reserva vinculada.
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
                {t.media ? (
                  <p className="font-medium">📎 {t.media.fileName || (t.media.kind === "image" ? "Foto" : "Archivo")}</p>
                ) : null}
                {t.content}
              </div>
              {t.attachment ? <AttachmentEffects media={t.media} effects={t.attachment} /> : null}
              {t.escalate ? (
                <span className="mt-1 max-w-[85%] text-xs text-amber-600 dark:text-amber-400">
                  🚩 Esto pasaría a un humano{t.escalateReason ? `: ${t.escalateReason}` : ""}
                </span>
              ) : null}
              {t.direct ? (
                <span className="mt-1 text-xs text-foreground/50">📄 Respuesta fija para comprobantes (no pasa por la IA)</span>
              ) : null}
              {t.statusPreview ? (
                <span className="mt-1 text-xs text-foreground/50">🏷 El estado pasaría a &quot;{t.statusPreview}&quot;</span>
              ) : null}
              {t.outcome === "awaiting_client" ? <span className="mt-1 text-xs text-foreground/50">{FOLLOW_UP_LABEL}</span> : null}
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
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          ref={fileRef}
          type="file"
          accept={ATTACH_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) attach(file);
          }}
        />
        <Button type="button" variant="secondary" disabled={pending} onClick={() => fileRef.current?.click()}>
          📎 Adjuntar foto o PDF
        </Button>
        {LOCATIONS.map((l) => (
          <Button key={l.label} type="button" variant="secondary" disabled={pending} onClick={() => sendLocation(l.text)}>
            📍 {l.label}
          </Button>
        ))}
        <span className="w-full text-xs text-foreground/50">
          El texto escrito arriba viaja como pie del adjunto. La lectura del archivo usa el modelo elegido y no guarda nada.
        </span>
      </div>
    </div>
  );
}
