"use client";

import { useActionState, useRef, useEffect, useCallback, useMemo, useState, type KeyboardEvent, type ChangeEvent, type FormEvent } from "react";
import { FormError } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { sendMessage, suggestReply, type MessageActionState } from "@/app/(app)/whatsapp/actions";
import { hasBlank } from "@/lib/whatsapp/quick-reply-base";
import { matchQuickReplies } from "@/lib/whatsapp/quick-reply-match";
import type { QuickReplySetup } from "@/lib/whatsapp/quick-replies";
import { fillTemplate, splitByMarkers, unresolvedMarkers } from "@/lib/whatsapp/template-vars";
import { MissingValues } from "@/components/whatsapp/template-text";
import { QuickReplyDropdown } from "@/components/whatsapp/quick-reply-dropdown";
import { QuickReplyManagerModal } from "@/components/whatsapp/quick-reply-manager";
import { EmojiPicker } from "@/components/whatsapp/emoji-picker";
import { AttachmentPreview } from "@/components/whatsapp/attachment-preview";
import { HOLD_REFRESH_ATTR } from "@/components/auto-refresh";
import { readDraft, writeDraft } from "@/lib/client/local-draft";
import { quoteAuthor, quoteText } from "@/lib/whatsapp/reply-quote";
import type { MessageData } from "@/components/whatsapp/message-bubble";

const initialState: MessageActionState = {};
const MAX_ATTACHMENT_BYTES = 16 * 1024 * 1024; // 16 MB — mismo tope que valida el servidor (ver whatsapp/actions.ts)

// Borrador por conversación en este navegador: lo escrito sobrevive a una
// recarga o a irse a otro chat y volver. Se borra al enviar con éxito o al
// vaciar el cuadro.
const draftKey = (conversationId: string) => `andes:wa-draft:${conversationId}`;

export function SendForm({
  conversationId,
  setup,
  replyTo,
  onCancelReply,
  onQuoteClick,
}: {
  conversationId: string;
  setup: QuickReplySetup;
  /** v240: mensaje elegido con «Responder»: se manda como respuesta citada. */
  replyTo?: MessageData | null;
  onCancelReply?: () => void;
  onQuoteClick?: (message: MessageData) => void;
}) {
  const action = sendMessage.bind(null, conversationId);
  const [state, formAction] = useActionState(action, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  // Valores de las `{{variables}}` para este chat (precios del día de la consulta).
  const context = setup.context;

  // Plantillas rápidas ("/") — ver quick-reply-match.ts. `replies` es la
  // lista viva (se actualiza sola al crear/editar/borrar desde el modal, sin
  // recargar la conversación).
  const [replies, setReplies] = useState(setup.replies);
  // Copia del texto solo para pintar en rojo los `{{datos}}` sin valor; el
  // textarea sigue sin controlar (lo resetea el envío exitoso).
  const [composerText, setComposerText] = useState("");
  const [slashQuery, setSlashQuery] = useState<string | null>(null); // null = cerrado
  const [suppressed, setSuppressed] = useState(false); // Escape lo cierra hasta la próxima tecla
  const [activeIndex, setActiveIndex] = useState(0);
  const [managerOpen, setManagerOpen] = useState(false);
  const [managerSeed, setManagerSeed] = useState<string | undefined>(undefined);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [attachedPreviewUrl, setAttachedPreviewUrl] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string>();

  // Borrador con IA: solo llena el cuadro de texto. `previous` es lo que había
  // escrito, para poder volver atrás.
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<{ previous: string; warning: string | null } | null>(null);
  const [composerError, setComposerError] = useState<string>();

  const filtered = useMemo(() => matchQuickReplies(replies, slashQuery ?? ""), [replies, slashQuery]);
  const dropdownOpen = slashQuery !== null && !suppressed;
  const clampedIndex = Math.min(activeIndex, Math.max(filtered.length - 1, 0));
  const hasMarkers = splitByMarkers(composerText).some((p) => p.marker);

  // Ajusta el alto al contenido (hasta el tope de max-h en el className).
  const autoResize = useCallback(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  const resetAllowed = useRef(false);
  useEffect(() => {
    // Al montar no hay nada que limpiar (y borraría el borrador recuperado).
    if (state === initialState) return;
    if (!state.error) {
      resetAllowed.current = true;
      formRef.current?.reset();
      resetAllowed.current = false;
      // reset() no dispara "input", así que volvemos al alto inicial a mano.
      autoResize();
    }
  }, [state, autoResize]);

  // Al elegir «Responder», el cursor va al cuadro de texto (sin setState).
  const replyToId = replyTo?.id;
  useEffect(() => {
    if (replyToId) textRef.current?.focus();
  }, [replyToId]);

  // Recupera el borrador guardado de este chat. Depende de la conversación:
  // al pasar de un chat a otro, la página no remonta este formulario.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const saved = readDraft(draftKey(conversationId));
    el.value = saved;
    // localStorage solo existe en el cliente: leerlo en el render rompería la hidratación.
    setComposerText(saved);
    autoResize();
  }, [conversationId, autoResize]);

  /** Copia del texto para la UI + borrador local, en cada cambio del cuadro. */
  function updateText(value: string) {
    setComposerText(value);
    writeDraft(draftKey(conversationId), value);
  }

  // Red de seguridad si el componente se desmonta con un adjunto todavía
  // puesto (ej. se navega a otra conversación) — en el camino normal ya se
  // libera a mano en setAttachment, esto solo evita la pérdida de memoria del
  // caso borde. Sin setState acá, no dispara el lint de abajo.
  useEffect(() => {
    return () => {
      if (attachedPreviewUrl) URL.revokeObjectURL(attachedPreviewUrl);
    };
  }, [attachedPreviewUrl]);

  // Escribir "/" como primer carácter del mensaje muestra la lista — igual
  // que "Respuestas rápidas" en la app de WhatsApp Business.
  function handleInput() {
    autoResize();
    setSuppressed(false);
    const value = textRef.current?.value ?? "";
    updateText(value);
    const firstLine = value.split("\n", 1)[0];
    const nextQuery = firstLine.startsWith("/") ? firstLine.slice(1) : null;
    setSlashQuery(nextQuery);
    if (nextQuery !== null) setEmojiOpen(false); // no superponer los dos popovers
  }

  /** Inserta en el cursor (emojis) sin pisar el resto de lo que ya se escribió. */
  function insertAtCursor(snippet: string) {
    const el = textRef.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.value = el.value.slice(0, start) + snippet + el.value.slice(end);
    updateText(el.value);
    autoResize();
    el.focus();
    const cursor = start + snippet.length;
    el.setSelectionRange(cursor, cursor);
  }

  /** Reemplaza todo el contenido (plantillas rápidas: elegir una es como "ejecutar un comando"). */
  function insertReplyText(text: string) {
    const el = textRef.current;
    if (!el) return;
    el.value = text;
    updateText(text);
    setSlashQuery(null);
    autoResize();
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }

  async function handleSuggest() {
    setComposerError(undefined);
    setDrafting(true);
    const result = await suggestReply(conversationId).catch(() => ({ error: "Sin conexión. Probá de nuevo.", draft: undefined }));
    setDrafting(false);
    if (!result.draft) {
      setComposerError(result.error);
      return;
    }
    // Se lee recién ahora: pudo seguir escribiendo mientras se armaba.
    const previous = textRef.current?.value ?? "";
    insertReplyText(result.draft.text);
    setDraft({ previous, warning: result.draft.warning });
  }

  function undoDraft() {
    insertReplyText(draft?.previous ?? "");
    setDraft(null);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    setSlashQuery(null); // cierra el picker al enviar, no hace falta esperar el resultado
    const el = textRef.current;
    if (el && hasBlank(el.value)) {
      e.preventDefault();
      setComposerError("Antes de enviar, completá lo que está entre corchetes.");
      const start = el.value.search(/\[\s*completar/i);
      const end = el.value.indexOf("]", start);
      el.focus();
      el.setSelectionRange(start, end < 0 ? el.value.length : end + 1);
      return;
    }
    const missing = el ? unresolvedMarkers(el.value, context) : [];
    if (el && missing.length > 0) {
      e.preventDefault();
      setComposerError(`Hay datos sin valor: ${missing.map((m) => m.raw).join(", ")}. Reemplazalos a mano antes de enviar.`);
      el.focus();
      el.setSelectionRange(missing[0].start, missing[0].end);
      return;
    }
    setComposerError(undefined);
    setDraft(null);
  }

  function openManager(seed?: string) {
    setManagerSeed(seed);
    setManagerOpen(true);
    setSlashQuery(null);
  }

  /** Genera (y libera la anterior) la miniatura acá mismo, en el evento que
   *  elige el archivo — no en un efecto reaccionando a `attachedFile` (ver
   *  AttachmentPreview, mismo criterio que ya usa inspection-wizard.tsx). */
  function setAttachment(file: File | null) {
    if (attachedPreviewUrl) URL.revokeObjectURL(attachedPreviewUrl);
    setAttachedFile(file);
    setAttachedPreviewUrl(file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setAttachmentError(undefined);
    if (!file) {
      setAttachment(null);
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachmentError("El archivo es demasiado grande (máximo 16 MB).");
      e.target.value = "";
      setAttachment(null);
      return;
    }
    setAttachment(file);
  }

  function removeAttachment() {
    setAttachment(null);
    setAttachmentError(undefined);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!dropdownOpen) {
      if (e.key === "Escape" && replyTo) {
        e.preventDefault();
        onCancelReply?.();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered.length > 0) insertReplyText(fillTemplate(filtered[clampedIndex].text, context));
      else openManager(slashQuery || undefined);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setSuppressed(true);
    }
  }

  return (
    <>
      <form
        ref={formRef}
        action={formAction}
        onSubmit={handleSubmit}
        onReset={(e) => {
          // React 19 resetea solo el <form action> al terminar, también si el
          // envío falló. Se frena: lo escrito y el adjunto solo se borran con
          // el reset de arriba (envío exitoso).
          if (!resetAllowed.current) {
            e.preventDefault();
            return;
          }
          setAttachment(null);
          setAttachmentError(undefined);
          updateText("");
          onCancelReply?.();
        }}
        // Con algo escrito o adjunto, AutoRefresh no refresca si hubo un deploy
        // (Next recargaría la página entera y lo borraría).
        {...(composerText.trim() || attachedFile || replyTo ? { [HOLD_REFRESH_ATTR]: "1" } : {})}
        className="flex flex-col gap-2 border-t border-foreground/10 pt-3"
      >
        <FormError>{composerError ?? state.error ?? attachmentError}</FormError>
        {replyTo ? (
          <div className="flex items-stretch gap-2 rounded-lg border-l-4 border-foreground/40 bg-foreground/[0.06] py-1.5 pl-2.5 pr-1 text-sm">
            <input type="hidden" name="replyToId" value={replyTo.id} />
            <button type="button" onClick={() => onQuoteClick?.(replyTo)} className="min-w-0 flex-1 text-left">
              <span className="block text-xs font-medium text-foreground/70">Respondiendo a {quoteAuthor(replyTo)}</span>
              <span className="line-clamp-2 break-words text-foreground/60">{quoteText(replyTo)}</span>
            </button>
            <button
              type="button"
              onClick={onCancelReply}
              title="Sacar la cita"
              aria-label="Sacar la cita"
              className="flex w-9 shrink-0 items-center justify-center rounded-md text-foreground/50 hover:bg-foreground/5 hover:text-foreground"
            >
              ✕
            </button>
          </div>
        ) : null}
        {attachedFile && (
          <AttachmentPreview file={attachedFile} previewUrl={attachedPreviewUrl} onRemove={removeAttachment} />
        )}
        {draft ? (
          <div className="rounded-lg bg-violet-500/10 px-3 py-2 text-sm text-violet-800 dark:text-violet-300">
            <p>
              Borrador de la IA. Revisalo antes de enviarlo.{" "}
              <button type="button" onClick={undoDraft} className="font-medium underline underline-offset-2">
                Deshacer
              </button>
            </p>
            {draft.warning ? <p className="mt-1 font-medium">Ojo: {draft.warning}</p> : null}
          </div>
        ) : null}
        {/* Los botones de adjuntar/emoji quedaron en la fila de abajo, no acá
            — con los dos adentro de esta fila, en un celular angosto el
            textarea quedaba apretado a un tercio del ancho disponible. */}
        <div className="relative flex items-end gap-2">
          {dropdownOpen && (
            <QuickReplyDropdown
              replies={filtered}
              query={slashQuery ?? ""}
              context={context}
              activeIndex={clampedIndex}
              onHover={setActiveIndex}
              onSelect={(r) => insertReplyText(fillTemplate(r.text, context))}
              onManage={() => openManager(slashQuery || undefined)}
            />
          )}
          <div className="relative min-w-0 flex-1">
            {/* Calco del texto detrás del textarea (transparente) para marcar en
                rojo los datos sin valor: un textarea no puede pintar partes. */}
            {hasMarkers ? (
              <div
                ref={mirrorRef}
                aria-hidden
                className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-transparent p-2.5 text-base text-transparent"
              >
                {splitByMarkers(composerText).map((part, i) =>
                  part.marker ? (
                    <mark key={i} className="rounded-sm bg-red-500/30 text-transparent">
                      {part.text}
                    </mark>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
                {"\n"}
              </div>
            ) : null}
          <textarea
            ref={textRef}
            onScroll={(e) => {
              if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onBlur={() => window.setTimeout(() => setSuppressed(true), 150)}
            onFocus={() => setSuppressed(false)}
            name="text"
            rows={2}
            placeholder={attachedFile ? "Agregá un texto (opcional)…" : 'Escribí un mensaje… (probá "/" para una plantilla)'}
            required={!attachedFile}
            className="relative block max-h-[40vh] min-h-[2.5rem] w-full resize-none rounded-lg border border-foreground/15 bg-transparent p-2.5 text-base outline-none focus:border-foreground/40"
          />
          </div>
          <SubmitButton pendingLabel="Enviando…">Enviar</SubmitButton>
        </div>
        <MissingValues text={composerText} context={context} />
        <div className="flex items-center gap-1">
          <input ref={fileInputRef} type="file" name="file" onChange={handleFileChange} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Adjuntar foto o archivo"
            aria-label="Adjuntar foto o archivo"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg text-foreground/60 hover:bg-foreground/5 hover:text-foreground"
          >
            📎
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setEmojiOpen((o) => !o);
                setSuppressed(true); // no superponer con el picker de plantillas rápidas
              }}
              title="Emojis"
              aria-label="Emojis"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg text-foreground/60 hover:bg-foreground/5 hover:text-foreground"
            >
              😊
            </button>
            {emojiOpen && <EmojiPicker onSelect={insertAtCursor} onClose={() => setEmojiOpen(false)} />}
          </div>
          <button
            type="button"
            onClick={handleSuggest}
            disabled={drafting}
            className="h-9 shrink-0 rounded-lg border border-foreground/15 px-2.5 text-xs font-medium hover:bg-foreground/5 disabled:opacity-50"
          >
            {drafting ? "Escribiendo…" : "✨ Sugerir respuesta"}
          </button>
          <button
            type="button"
            onClick={() => openManager()}
            className="h-9 min-w-0 truncate px-2 text-xs font-medium text-foreground/60 hover:text-foreground"
          >
            🗂️ Plantillas <span className="hidden text-foreground/35 sm:inline">(o escribí &quot;/&quot;)</span>
          </button>
        </div>
      </form>

      {/* Fuera del <form> de arriba a propósito: el modal tiene sus propios
          <form> internos (crear/editar plantilla) y un <form> anidado dentro
          de otro es HTML inválido — el submit del de adentro terminaba
          disparando el de afuera (recargaba la página y no guardaba nada). */}
      <QuickReplyManagerModal
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        replies={replies}
        onChange={setReplies}
        context={context}
        canReview={setup.canReview}
        onUse={insertReplyText}
        initialShortcut={managerSeed}
      />
    </>
  );
}
