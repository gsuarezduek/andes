"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { TextField, TextareaField, FormError } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ConfirmDeleteCard } from "@/components/ui/confirm-delete-card";
import {
  createQuickReply,
  updateQuickReply,
  deleteQuickReply,
  loadBaseQuickReplies,
  reviewFixedAmounts,
  type FixedAmountReviewItem,
} from "@/app/(app)/whatsapp/quick-reply-actions";
import type { QuickReplyOption } from "@/lib/whatsapp/quick-replies";
import { BASE_QUICK_REPLIES } from "@/lib/whatsapp/quick-reply-base";
import { fillTemplate, type TemplateContext } from "@/lib/whatsapp/template-vars";
import { MarkedText, MissingValues, PriceDateNote, VariablePicker } from "@/components/whatsapp/template-text";
import { FixedAmountReview } from "@/components/whatsapp/quick-reply-review";

/** Atajo + texto con "Insertar dato" en el cursor y la vista previa con los valores de hoy. */
function TemplateFields({
  shortcut,
  onShortcut,
  text,
  onText,
  context,
  placeholder,
}: {
  shortcut: string;
  onShortcut: (v: string) => void;
  text: string;
  onText: (v: string) => void;
  context: TemplateContext;
  placeholder?: string;
}) {
  const textRef = useRef<HTMLTextAreaElement>(null);

  function insert(marker: string) {
    const el = textRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    onText(text.slice(0, start) + marker + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + marker.length, start + marker.length);
    });
  }

  const preview = fillTemplate(text, context);
  return (
    <>
      <TextField id="shortcut" label="Atajo" prefix="/" value={shortcut} onChange={(e) => onShortcut(e.target.value)} placeholder="horario" required />
      <TextareaField
        ref={textRef}
        id="text"
        label="Texto"
        value={text}
        onChange={(e) => onText(e.target.value)}
        placeholder={placeholder}
        required
        rows={3}
      />
      {context.variables.length > 0 ? <VariablePicker context={context} onInsert={insert} /> : null}
      {text.includes("{") ? (
        <div className="rounded-lg bg-foreground/5 p-2 text-sm">
          <p className="mb-1 text-xs font-medium text-foreground/50">Vista previa</p>
          <MarkedText text={preview} className="text-foreground/80" />
          <div className="mt-1">
            <MissingValues text={preview} context={context} />
          </div>
        </div>
      ) : null}
    </>
  );
}

function CreateForm({
  initialShortcut,
  context,
  onCreated,
}: {
  initialShortcut?: string;
  context: TemplateContext;
  onCreated: (reply: QuickReplyOption) => void;
}) {
  const [shortcut, setShortcut] = useState(initialShortcut ?? "");
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setError(undefined);
    start(async () => {
      const result = await createQuickReply({}, formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.reply) {
        onCreated(result.reply);
        setShortcut("");
        setText("");
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
      <FormError>{error}</FormError>
      <TemplateFields
        shortcut={shortcut}
        onShortcut={setShortcut}
        text={text}
        onText={setText}
        context={context}
        placeholder="El Polo sale {{precio:polo}} por día…"
      />
      <Button type="submit" variant="secondary" className="self-start" disabled={pending}>
        {pending ? "Creando…" : "+ Crear plantilla"}
      </Button>
    </form>
  );
}

function QuickReplyRow({
  reply,
  context,
  onUse,
  onUpdated,
  onDeleted,
}: {
  reply: QuickReplyOption;
  context: TemplateContext;
  onUse?: (text: string) => void;
  onUpdated: (reply: QuickReplyOption) => void;
  onDeleted: (id: string) => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "confirmDelete">("view");
  const [shortcut, setShortcut] = useState(reply.shortcut);
  const [text, setText] = useState(reply.text);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setError(undefined);
    start(async () => {
      const result = await updateQuickReply(reply.id, {}, formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.reply) {
        onUpdated(result.reply);
        setMode("view");
      }
    });
  }

  if (mode === "confirmDelete") {
    return (
      <ConfirmDeleteCard
        as="div"
        message={`¿Eliminar la plantilla "/${reply.shortcut}"?`}
        action={async () => {
          await deleteQuickReply(reply.id);
          onDeleted(reply.id);
        }}
        onCancel={() => setMode("view")}
      />
    );
  }

  if (mode === "edit") {
    return (
      <li className="rounded-lg border border-foreground/15 p-3">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <FormError>{error}</FormError>
          <TemplateFields shortcut={shortcut} onShortcut={setShortcut} text={text} onText={setText} context={context} />
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setShortcut(reply.shortcut);
                setText(reply.text);
                setError(undefined);
                setMode("view");
              }}
              className="text-xs text-foreground/50"
            >
              Cancelar
            </button>
            <Button type="submit" disabled={pending} className="ml-auto h-auto px-2.5 py-1 text-xs">
              {pending ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </form>
      </li>
    );
  }

  const filled = fillTemplate(reply.text, context);
  return (
    <li className="flex flex-col gap-1 px-1 py-2.5 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-medium">/{reply.shortcut}</p>
        <div className="flex shrink-0 items-center gap-2 text-xs">
          {onUse && (
            <button type="button" onClick={() => onUse(filled)} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
              Usar
            </button>
          )}
          <button type="button" onClick={() => setMode("edit")} className="text-foreground/50 hover:text-foreground">
            Editar
          </button>
          <button type="button" onClick={() => setMode("confirmDelete")} className="text-foreground/40 hover:text-red-600">
            Eliminar
          </button>
        </div>
      </div>
      <MarkedText text={filled} className="text-foreground/60" />
    </li>
  );
}

/**
 * Administración completa de plantillas rápidas: crear, editar, borrar y
 * (si `onUse` está disponible) insertar directo en el compositor sin cerrar
 * el modal en el medio de escribir. Compartidas para todo el equipo — mismo
 * criterio que las notas. Un admin además puede revisar los montos fijos.
 */
export function QuickReplyManagerModal({
  open,
  onClose,
  replies,
  onChange,
  onUse,
  initialShortcut,
  context,
  canReview = false,
}: {
  open: boolean;
  onClose: () => void;
  replies: QuickReplyOption[];
  onChange: (next: QuickReplyOption[]) => void;
  onUse?: (text: string) => void;
  initialShortcut?: string;
  context: TemplateContext;
  canReview?: boolean;
}) {
  const missing = BASE_QUICK_REPLIES.filter((b) => !replies.some((r) => r.shortcut === b.shortcut));
  const [loading, startLoading] = useTransition();
  const [loadError, setLoadError] = useState<string>();
  const [review, setReview] = useState<{ items: FixedAmountReviewItem[]; context: TemplateContext } | null>(null);
  const [reviewing, startReviewing] = useTransition();
  const [reviewNotice, setReviewNotice] = useState<string>();

  function loadBase() {
    setLoadError(undefined);
    startLoading(async () => {
      const result = await loadBaseQuickReplies();
      if (result.replies) onChange(result.replies);
      else setLoadError(result.error);
    });
  }

  function openReview() {
    setLoadError(undefined);
    setReviewNotice(undefined);
    startReviewing(async () => {
      const result = await reviewFixedAmounts().catch(() => ({ error: "Sin conexión. Probá de nuevo.", items: undefined, context: undefined }));
      if (result.items && result.context) setReview({ items: result.items, context: result.context });
      else setLoadError(result.error);
    });
  }

  if (review) {
    return (
      <Modal open={open} onClose={onClose} title="Revisar montos fijos" className="max-w-lg">
        <FixedAmountReview
          items={review.items}
          context={review.context}
          onDone={(result) => {
            if (result.replies) onChange(result.replies);
            setReviewNotice(result.notice);
            setReview(null);
          }}
          onCancel={() => setReview(null)}
        />
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title="Plantillas rápidas" className="max-w-lg">
      <p className="mb-3 text-xs text-foreground/50">
        Se invocan escribiendo <span className="font-medium">/</span> seguido del atajo, al escribir un mensaje. Los datos entre llaves
        dobles (<span className="font-medium">{"{{precio:polo}}"}</span>, <span className="font-medium">{"{{franquicia}}"}</span>…) se
        completan solos con los precios de los autos, Configuración → Condiciones y la web. Elegilos con «Insertar dato».{" "}
        <PriceDateNote context={context} />
      </p>
      {reviewNotice ? <p className="mb-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">{reviewNotice}</p> : null}
      {missing.length > 0 ? (
        <div className="mb-3 rounded-lg border border-foreground/10 p-3 text-sm">
          <p className="text-foreground/70">Plantillas sugeridas: {missing.map((m) => `/${m.shortcut}`).join(", ")}.</p>
          <Button type="button" variant="secondary" className="mt-2 h-9 px-3 text-sm" onClick={loadBase} disabled={loading}>
            {loading ? "Agregando…" : "Agregarlas"}
          </Button>
        </div>
      ) : null}
      {canReview && replies.length > 0 ? (
        <Button type="button" variant="secondary" className="mb-3 h-9 px-3 text-sm" onClick={openReview} disabled={reviewing}>
          {reviewing ? "Buscando montos…" : "🔎 Revisar montos fijos"}
        </Button>
      ) : null}
      <FormError>{loadError}</FormError>
      <CreateForm
        initialShortcut={initialShortcut}
        context={context}
        onCreated={(reply) => onChange([...replies, reply].sort((a, b) => a.shortcut.localeCompare(b.shortcut)))}
      />
      {replies.length > 0 ? (
        <ul className="mt-3 flex max-h-80 flex-col divide-y divide-foreground/10 overflow-y-auto">
          {replies.map((r) => (
            <QuickReplyRow
              key={`${r.id}:${r.text}`}
              reply={r}
              context={context}
              onUse={
                onUse
                  ? (text) => {
                      onUse(text);
                      onClose();
                    }
                  : undefined
              }
              onUpdated={(updated) =>
                onChange(replies.map((r2) => (r2.id === updated.id ? updated : r2)).sort((a, b) => a.shortcut.localeCompare(b.shortcut)))
              }
              onDeleted={(id) => onChange(replies.filter((r2) => r2.id !== id))}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-foreground/50">Todavía no hay ninguna plantilla creada.</p>
      )}
      <div className="mt-4 flex justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </Modal>
  );
}
