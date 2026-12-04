"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { formatDateTime } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { PinToggle } from "@/components/whatsapp/pin-toggle";
import { useDebouncedCallback } from "@/lib/client/use-debounced-callback";
import { bulkConversations, searchConversationIdsByMessage } from "@/app/(app)/whatsapp/actions";
import { messagePreview } from "@/lib/whatsapp/message-preview";
import { isMarkedUnread } from "@/lib/whatsapp/triage";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { isFollowUpStale } from "@/lib/whatsapp/follow-up";
import type { BulkOp, listConversations } from "@/lib/whatsapp/conversations";

type Conversation = Awaited<ReturnType<typeof listConversations>>[number];

const STATE_BG: Record<Conversation["state"], string> = {
  confirm: "bg-emerald-500/5 dark:bg-emerald-500/10",
  transfer: "bg-red-500/5 dark:bg-red-500/10",
  unread: "bg-amber-500/5 dark:bg-amber-500/10",
  confirmed: "bg-violet-500/5 dark:bg-violet-500/10",
  followup: "bg-blue-500/5 dark:bg-blue-500/10",
  read: "",
};

/** Sin leer en Andes: llegó algo que nadie abrió ni contestó, o se marcó a mano. */
function isUnread(c: Conversation): boolean {
  return c.needsReply || isMarkedUnread(c);
}

/**
 * Busca por nombre del cliente o teléfono en el momento (sin ida y vuelta al
 * servidor, ya están cargados) y, en paralelo, por texto de los mensajes
 * contra el servidor (con debounce) — el resultado es la unión de ambos, en
 * el mismo buscador. `filters` (los tabs Todas/No leídas) se renderiza en la
 * misma fila para no sumar una fila aparte.
 */
export function ConversationList({
  conversations,
  filters,
  globalBotEnabled,
  followUpStaleDays,
  archivedView = false,
}: {
  conversations: Conversation[];
  filters?: React.ReactNode;
  globalBotEnabled: boolean;
  followUpStaleDays: number;
  /** Viendo "Archivadas": la acción pasa a ser desarchivar. */
  archivedView?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [messageMatchIds, setMessageMatchIds] = useState<Set<string> | null>(null);
  const [searching, setSearching] = useState(false);
  const requestIdRef = useRef(0);

  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulkError, setBulkError] = useState<string>();
  const [pending, startBulk] = useTransition();

  // Ojo: NO envolver esto en `useTransition`/`startTransition` — Next.js ya
  // envuelve la navegación de un <Link> en su propia transición, y React
  // encola una transición async nueva detrás de una que ya está pendiente en
  // la misma raíz. Con esto en un `startTransition`, un click para entrar a
  // una conversación quedaba pegado hasta que esta búsqueda (lenta contra
  // muchos mensajes) terminaba — a veces varios segundos. Un estado plano no
  // compite con la transición de navegación.
  const searchMessages = useDebouncedCallback((q: string) => {
    if (q.trim().length < 2) {
      setMessageMatchIds(null);
      setSearching(false);
      return;
    }
    const requestId = ++requestIdRef.current;
    setSearching(true);
    searchConversationIdsByMessage(q)
      .then((ids) => {
        if (requestIdRef.current !== requestId) return; // respuesta vieja, ya hay una búsqueda más nueva
        setMessageMatchIds(new Set(ids));
      })
      .finally(() => {
        if (requestIdRef.current === requestId) setSearching(false);
      });
  }, 300);

  useEffect(() => {
    searchMessages(query);
  }, [query, searchMessages]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        (c.customer?.name?.toLowerCase().includes(q) ?? false) ||
        c.phoneE164.toLowerCase().includes(q) ||
        (messageMatchIds?.has(c.id) ?? false),
    );
  }, [query, conversations, messageMatchIds]);

  const unread = filtered.filter(isUnread);
  // Solo cuenta lo que sigue en pantalla: el listado se refresca solo y una
  // conversación elegida pudo salir del filtro.
  const chosen = filtered.filter((c) => selected.has(c.id));

  /** Lo más nuevo que se ve en pantalla: lo que llegue después no se marca como leído. */
  function seenUntil(list: Conversation[]): string {
    const latest = Math.max(0, ...list.map((c) => c.lastInboundAt?.getTime() ?? 0));
    return new Date(latest).toISOString();
  }

  function runBulk(list: Conversation[], op: BulkOp) {
    setBulkError(undefined);
    startBulk(async () => {
      const result = await bulkConversations(list.map((c) => c.id), op, seenUntil(list));
      if (result.error) {
        setBulkError(result.error);
        return;
      }
      setConfirmAll(false);
      stopSelecting();
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const bulkButton =
    "h-9 rounded-lg border border-foreground/15 px-3 text-sm font-medium transition-colors hover:bg-foreground/5 disabled:opacity-40";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        {filters}
        <div className="relative min-w-0">
          <svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/40"
          >
            <circle cx="8.5" cy="8.5" r="6" />
            <path d="M17 17l-4-4" strokeLinecap="round" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre, teléfono o mensaje…"
            className="h-9 w-full rounded-lg border border-foreground/15 bg-transparent pl-9 pr-3 text-sm outline-none focus:border-foreground/40"
          />
          {searching ? (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-foreground/40">Buscando…</span>
          ) : null}
        </div>
      </div>

      <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 bg-background py-1">
        {selecting ? (
          <>
            <label className="flex h-9 items-center gap-2 pr-1 text-sm font-medium">
              <input
                type="checkbox"
                className="size-5 accent-current"
                checked={chosen.length > 0 && chosen.length === filtered.length}
                onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((c) => c.id)) : new Set())}
              />
              {chosen.length === 0 ? "Elegir todas" : `${chosen.length} elegida${chosen.length === 1 ? "" : "s"}`}
            </label>
            <button type="button" className={bulkButton} disabled={pending || chosen.length === 0} onClick={() => runBulk(chosen, "read")}>
              Marcar leídas
            </button>
            <button type="button" className={bulkButton} disabled={pending || chosen.length === 0} onClick={() => runBulk(chosen, "unread")}>
              Marcar no leídas
            </button>
            <button
              type="button"
              className={bulkButton}
              disabled={pending || chosen.length === 0}
              onClick={() => runBulk(chosen, archivedView ? "unarchive" : "archive")}
            >
              {archivedView ? "Desarchivar" : "Archivar"}
            </button>
            <button type="button" className="h-9 px-2 text-sm text-foreground/60 hover:text-foreground" onClick={stopSelecting}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button type="button" className={bulkButton} disabled={filtered.length === 0} onClick={() => setSelecting(true)}>
              Seleccionar
            </button>
            {unread.length > 0 ? (
              <button type="button" className={bulkButton} disabled={pending} onClick={() => setConfirmAll(true)}>
                Marcar todos como leídos ({unread.length})
              </button>
            ) : null}
          </>
        )}
        {bulkError && !confirmAll ? <p className="text-sm text-red-600">{bulkError}</p> : null}
      </div>

      <Modal open={confirmAll} onClose={() => setConfirmAll(false)} title="Marcar todos como leídos">
        <p className="text-sm text-foreground/70">
          Se marca{unread.length === 1 ? " 1 conversación" : `n ${unread.length} conversaciones`} de la vista actual
          {query.trim() ? " (con la búsqueda aplicada)" : ""} y dejan de contar como sin responder, para todo el equipo.
          Si el cliente vuelve a escribir, aparecen de nuevo.
        </p>
        {bulkError ? <p className="mt-2 text-sm text-red-600">{bulkError}</p> : null}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmAll(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button type="button" className="flex-1" onClick={() => runBulk(unread, "read")} disabled={pending || unread.length === 0}>
            {pending ? "Marcando…" : "Marcar leídas"}
          </Button>
        </div>
      </Modal>

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
          Sin coincidencias.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
          {filtered.map((c) => {
            const stale = c.state === "followup" && isFollowUpStale(c.followUpAt, followUpStaleDays);
            return (
            <li key={c.id}>
              <Link
                href={`/whatsapp/${c.id}`}
                onClick={(e) => {
                  if (!selecting) return;
                  e.preventDefault();
                  toggle(c.id);
                }}
                className={`flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-foreground/[0.03] ${
                  stale ? "bg-orange-500/5 dark:bg-orange-500/10" : STATE_BG[c.state]
                }`}
              >
                {selecting ? (
                  <input
                    type="checkbox"
                    readOnly
                    tabIndex={-1}
                    checked={selected.has(c.id)}
                    aria-label={`Elegir ${c.customer?.name || c.phoneE164}`}
                    className="pointer-events-none size-5 shrink-0 accent-current"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className={`truncate ${isUnread(c) ? "font-bold" : "font-medium"}`}>{c.customer?.name || c.phoneE164}</p>
                    {c.state === "confirm" ? <Badge tone="emerald">A confirmar</Badge> : null}
                    {c.state === "transfer" ? <Badge tone="red">🚩 Transferido</Badge> : null}
                    {c.state === "unread" ? <Badge tone="amber">No leído</Badge> : null}
                    {c.state === "confirmed" ? <Badge tone="violet">Confirmado</Badge> : null}
                    {c.state === "followup" ? (
                      <Badge tone={stale ? "orange" : "blue"}>{stale ? "Hacer seguimiento · vencido" : "Hacer seguimiento"}</Badge>
                    ) : null}
                    {globalBotEnabled && !c.botEnabled && c.state !== "transfer" ? (
                      <Badge tone="red">Bot apagado</Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-sm text-foreground/60">{messagePreview(c.lastMessage)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                  <div className="flex items-center gap-1.5">
                    {c.lastMessageAt ? (
                      <span className="text-xs text-foreground/50">{formatDateTime(c.lastMessageAt)}</span>
                    ) : null}
                    {!selecting ? (
                      <>
                        <ReadToggle unread={isUnread(c)} disabled={pending} onToggle={() => runBulk([c], isUnread(c) ? "read" : "unread")} />
                        <PinToggle conversationId={c.id} pinned={c.pinnedAt != null} />
                      </>
                    ) : null}
                  </div>
                  {c.unreadCount > 0 ? (
                    <span
                      className="min-w-5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-center text-xs font-bold leading-none text-white"
                      aria-label={`${c.unreadCount} mensajes sin leer`}
                    >
                      {c.unreadCount > 99 ? "99+" : c.unreadCount}
                    </span>
                  ) : null}
                  {c.assignedTo ? <span className="text-xs text-foreground/50">{c.assignedTo.name}</span> : null}
                </div>
              </Link>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Atajo del listado: marcar leído / no leído sin abrir el chat. */
function ReadToggle({ unread, disabled, onToggle }: { unread: boolean; disabled: boolean; onToggle: () => void }) {
  const label = unread ? "Marcar como leído" : "Marcar como no leído";
  return (
    <button
      type="button"
      disabled={disabled}
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.preventDefault(); // está dentro del <Link> de la fila
        e.stopPropagation();
        onToggle();
      }}
      className="flex size-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-foreground/10"
    >
      <span
        className={`size-2.5 rounded-full ${unread ? "bg-emerald-600" : "border-[1.5px] border-foreground/30"}`}
      />
    </button>
  );
}
