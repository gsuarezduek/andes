"use client";

import { useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { IntentLink } from "@/components/ui/intent-link";
import { formatDateInput, formatDateTime, formatTime } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { PinToggle } from "@/components/whatsapp/pin-toggle";
import { useDebouncedCallback } from "@/lib/client/use-debounced-callback";
import {
  bulkConversations,
  searchConversations,
  setConversationStatus,
  setJobStatus,
  tagConversations,
} from "@/app/(app)/whatsapp/actions";
import { mediaLabel, messagePreview } from "@/lib/whatsapp/message-preview";
import { formatMinutes } from "@/lib/whatsapp/triage";
import {
  CATEGORIES,
  INTERNAL_CHAT_HELP,
  JOB_STATUSES,
  NO_TOPIC,
  STATUSES,
  categoryInfo,
  isInternalChat,
  statusInfo,
} from "@/lib/whatsapp/categories";
import { URGENT_REASON_LABEL } from "@/lib/whatsapp/labels";
import { dateToKey } from "@/lib/rooms/dates";
import { LostInquiryModal } from "@/components/whatsapp/lost-inquiry-modal";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { isFollowUpStale } from "@/lib/whatsapp/follow-up";
import type { BulkOp, listConversations, listJobAttachments } from "@/lib/whatsapp/conversations";
import type { InboxSearchResult } from "@/lib/whatsapp/inbox-search";
import { INBOX_SEARCH_MIN, MESSAGE_SEARCH_MIN, matchesNameOrPhone } from "@/lib/whatsapp/inbox-search-query";
import type { HighlightPart } from "@/lib/highlight-match";

type Conversation = Awaited<ReturnType<typeof listConversations>>[number];
type JobAttachment = Awaited<ReturnType<typeof listJobAttachments>>[number];

/** Hoy: solo la hora. Otro día: "02/12" (la fila en el celular no da para más). */
function shortMoment(d: Date): string {
  const key = formatDateInput(d);
  return key === formatDateInput(new Date()) ? formatTime(d) : key.slice(5).split("-").reverse().join("/");
}

const shortDate = (d: Date) => dateToKey(d).slice(5).split("-").reverse().join("/");

/** "5 h", "3 días". */
function formatAge(from: Date): string {
  const hours = Math.max(1, Math.floor((Date.now() - from.getTime()) / 3_600_000));
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} días`;
}

/** Fondo de la fila: lo más urgente manda (v175). */
function rowBackground(c: Conversation): string {
  if (c.alerts.urgent || c.alerts.transfer) return "bg-red-500/5 dark:bg-red-500/10";
  if (c.unread) return "bg-amber-500/5 dark:bg-amber-500/10";
  return "";
}

const isUnread = (c: Conversation) => c.unread;

/** Sin cambios de leído pendientes (constante: `useOptimistic` la devuelve tal cual). */
const NO_READ_OVERRIDES: Record<string, boolean> = {};

/** Una fila: el chat y, si vino del buscador por un mensaje, cuál y el pedazo que coincide. */
type Item = { c: Conversation; messageId?: string | null; snippet?: HighlightPart[] | null };

/** Resultados del servidor para `q` (v250): de todos los chats, no solo de la pestaña. */
type Remote = { q: string; results: InboxSearchResult[]; hasMore: boolean };

/**
 * Buscador (v250): mientras se tipea filtra al instante la pestaña por nombre
 * o teléfono (ya están cargados); desde 2 letras busca en el servidor en
 * todos los chats — abiertos, cerrados y postulaciones, sin mirar la pestaña
 * ni los filtros — por nombre, teléfono y mensajes, y muestra eso. Sin
 * mayúsculas ni tildes. Un resultado por mensaje abre el chat en ese mensaje.
 * `filters` (los tabs Todas/No leídas) se renderiza en la misma fila para no
 * sumar una fila aparte.
 */
export function ConversationList({
  conversations,
  total,
  moreHref,
  unreadInView,
  filters,
  sortControl,
  globalBotEnabled,
  followUpStaleDays,
  archivedView = false,
  openView = false,
  jobAttachments,
}: {
  /** Los primeros de la vista (v298); `total` son todos y `moreHref`, el link que muestra más. */
  conversations: Conversation[];
  total: number;
  moreHref?: string;
  /** Los no leídos de toda la vista que alcanza «Marcar todos como leídos», y su último entrante. */
  unreadInView: { ids: string[]; seenUntil: string };
  filters?: React.ReactNode;
  /** Selector "Ordenar por", a la derecha del buscador. */
  sortControl?: React.ReactNode;
  globalBotEnabled: boolean;
  followUpStaleDays: number;
  /** Viendo "Cerradas": la acción pasa a ser reabrir. */
  archivedView?: boolean;
  /** Viendo "Por responder": muestra hace cuánto consultó y permite marcar perdidas. */
  openView?: boolean;
  /** Solo en la bandeja de Postulaciones: los archivos que mandó cada uno. */
  jobAttachments?: JobAttachment[];
}) {
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<Remote | null>(null);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestIdRef = useRef(0);
  const q = query.trim();

  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmAll, setConfirmAll] = useState(false);
  const [losing, setLosing] = useState(false);
  const [bulkError, setBulkError] = useState<string>();
  const [pending, startBulk] = useTransition();
  // Leído / no leído cambia en pantalla al instante (v289): el punto, el fondo
  // y el contador no esperan al servidor; si falla, vuelve solo. El atajo de
  // cada fila va en su propia transición, así no traba el resto de la lista.
  const [, startRead] = useTransition();
  const [readOverrides, overrideRead] = useOptimistic(
    NO_READ_OVERRIDES,
    (current: Record<string, boolean>, patch: Record<string, boolean>) => ({ ...current, ...patch }),
  );

  // Ojo: NO envolver esto en `useTransition`/`startTransition` — Next.js ya
  // envuelve la navegación de un <Link> en su propia transición, y React
  // encola una transición async nueva detrás de una que ya está pendiente en
  // la misma raíz. Con esto en un `startTransition`, un click para entrar a
  // una conversación quedaba pegado hasta que esta búsqueda terminaba. Un
  // estado plano no compite con la transición de navegación.
  // Se dispara desde el `onChange`, no desde un efecto: hasta v249 un efecto
  // que dependía del debounce volvía a buscar en loop con cada respuesta.
  function search(term: string, limit?: number) {
    const requestId = ++requestIdRef.current;
    if (term.length < INBOX_SEARCH_MIN) {
      setRemote(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchConversations(term, 0, limit)
      .then((res) => {
        if (requestIdRef.current !== requestId) return; // respuesta vieja, ya hay una búsqueda más nueva
        setRemote({ q: term, ...res });
      })
      .catch(() => {})
      .finally(() => {
        if (requestIdRef.current === requestId) setSearching(false);
      });
  }
  const searchLater = useDebouncedCallback((term: string) => search(term), 300);

  function changeQuery(value: string) {
    setQuery(value);
    searchLater(value.trim());
  }

  function loadMore() {
    if (!remote) return;
    const requestId = requestIdRef.current;
    setLoadingMore(true);
    searchConversations(remote.q, remote.results.length)
      .then((res) => {
        if (requestIdRef.current !== requestId) return;
        setRemote((prev) => {
          if (!prev || prev.q !== remote.q) return prev;
          const seen = new Set(prev.results.map((r) => r.conversation.id));
          return { q: prev.q, results: [...prev.results, ...res.results.filter((r) => !seen.has(r.conversation.id))], hasMore: res.hasMore };
        });
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  }

  const remoteActive = remote != null && q.length >= INBOX_SEARCH_MIN && remote.q === q;
  // Los chats de la pestaña llegan frescos con cada auto-refresco: si un
  // resultado está en la pestaña, manda esa versión.
  const items = useMemo((): Item[] => {
    const withRead = (c: Conversation): Conversation => {
      const unread = readOverrides[c.id];
      return unread === undefined ? c : { ...c, unread, unreadCount: unread ? c.unreadCount : 0 };
    };
    if (remoteActive) {
      const fresh = new Map(conversations.map((c) => [c.id, c]));
      return remote.results.map((r) => ({
        c: withRead(fresh.get(r.conversation.id) ?? r.conversation),
        messageId: r.messageId,
        snippet: r.snippet,
      }));
    }
    if (!q) return conversations.map((c) => ({ c: withRead(c) }));
    return conversations
      .filter((c) => matchesNameOrPhone(c.customer?.name, c.phoneE164, q))
      .map((c) => ({ c: withRead(c) }));
  }, [remoteActive, remote, conversations, q, readOverrides]);
  const filtered = useMemo(() => items.map((i) => i.c), [items]);
  // Buscando todavía en todos los chats (lo que se ve es solo la pestaña).
  const waitingRemote = q.length >= INBOX_SEARCH_MIN && !remoteActive;

  // "Marcar todos" no toca los chats con una palabra sensible: un reclamo se
  // resuelve contestando o de a uno, nunca barriendo la lista.
  const unreadShown = filtered.filter((c) => isUnread(c) && !c.alertAt && !c.alerts.urgent);
  // Sin búsqueda son los de toda la vista, también los que todavía no se
  // cargaron; con búsqueda, los que se ven.
  const unread = q
    ? { ids: unreadShown.map((c) => c.id), seenUntil: seenUntil(unreadShown) }
    : { ids: unreadInView.ids.filter((id) => readOverrides[id] !== false), seenUntil: unreadInView.seenUntil };
  // Solo cuenta lo que sigue en pantalla: el listado se refresca solo y una
  // conversación elegida pudo salir del filtro.
  const chosen = filtered.filter((c) => selected.has(c.id));

  /** Lo más nuevo que se ve en pantalla: lo que llegue después no se marca como leído. */
  function seenUntil(list: Conversation[]): string {
    const latest = Math.max(0, ...list.map((c) => c.lastInboundAt?.getTime() ?? 0));
    return new Date(latest).toISOString();
  }

  /** El patch optimista de leído para una operación (`null` si no es de leído). */
  function readPatch(ids: string[], op: BulkOp): Record<string, boolean> | null {
    if (op !== "read" && op !== "unread") return null;
    return Object.fromEntries(ids.map((id) => [id, op === "unread"]));
  }

  /** Atajo de una fila: optimista y sin trabar las demás. */
  function toggleRead(c: Conversation) {
    const op: BulkOp = isUnread(c) ? "read" : "unread";
    setBulkError(undefined);
    startRead(async () => {
      overrideRead(readPatch([c.id], op) ?? {});
      const result = await bulkConversations([c.id], op, seenUntil([c]));
      if (result.error) setBulkError(result.error);
      else refreshRemote();
    });
  }

  function runBulk(ids: string[], op: BulkOp, until: string) {
    setBulkError(undefined);
    startBulk(async () => {
      const patch = readPatch(ids, op);
      if (patch) overrideRead(patch);
      const result = await bulkConversations(ids, op, until);
      if (result.error) {
        setBulkError(result.error);
        return;
      }
      setConfirmAll(false);
      stopSelecting();
      refreshRemote();
    });
  }

  const runBulkChosen = (op: BulkOp) => runBulk(chosen.map((c) => c.id), op, seenUntil(chosen));

  function runTag(value: string) {
    setBulkError(undefined);
    startBulk(async () => {
      const result = await tagConversations(chosen.map((c) => c.id), value === "auto" ? null : value);
      if (result.error) setBulkError(result.error);
      else {
        stopSelecting();
        refreshRemote();
      }
    });
  }

  function runStatus(value: string) {
    setBulkError(undefined);
    startBulk(async () => {
      const result = await setConversationStatus(chosen.map((c) => c.id), value === "auto" ? null : value);
      if (result.error) setBulkError(result.error);
      else {
        stopSelecting();
        refreshRemote();
      }
    });
  }

  /** Después de una acción, los resultados de fuera de la pestaña se vuelven a pedir (el auto-refresco no los trae). */
  function refreshRemote() {
    if (remoteActive) search(remote.q, Math.max(remote.results.length, 1));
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
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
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
              onChange={(e) => changeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") changeQuery("");
              }}
              placeholder="Buscar por nombre, teléfono o mensaje…"
              aria-label="Buscar en todos los chats"
              className="h-9 w-full rounded-lg border border-foreground/15 bg-transparent pl-9 pr-3 text-base outline-none focus:border-foreground/40 sm:text-sm"
            />
            {searching ? (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-foreground/40">Buscando…</span>
            ) : null}
          </div>
          {sortControl ? <div className="shrink-0">{sortControl}</div> : null}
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
              {chosen.length === 0 ? (!q && moreHref ? `Elegir las ${filtered.length} que se ven` : "Elegir todas") : `${chosen.length} elegida${chosen.length === 1 ? "" : "s"}`}
            </label>
            <button type="button" className={bulkButton} disabled={pending || chosen.length === 0} onClick={() => runBulkChosen("read")}>
              Marcar leídas
            </button>
            <button type="button" className={bulkButton} disabled={pending || chosen.length === 0} onClick={() => runBulkChosen("unread")}>
              Marcar no leídas
            </button>
            <button
              type="button"
              className={bulkButton}
              disabled={pending || chosen.length === 0}
              onClick={() => runBulkChosen(archivedView ? "unarchive" : "archive")}
            >
              {archivedView ? "Reabrir" : "Cerrar"}
            </button>
            {openView ? (
              <button type="button" className={bulkButton} disabled={pending || chosen.length === 0} onClick={() => setLosing(true)}>
                Marcar perdidas
              </button>
            ) : null}
            <select
              aria-label="Cambiar el estado de las elegidas"
              className={`${bulkButton} bg-background`}
              disabled={pending || chosen.length === 0}
              value=""
              onChange={(e) => runStatus(e.target.value)}
            >
              <option value="" disabled>
                Estado…
              </option>
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
              <option value="auto">Automático</option>
            </select>
            <select
              aria-label="Cambiar el tema de las elegidas"
              className={`${bulkButton} bg-background`}
              disabled={pending || chosen.length === 0}
              value=""
              onChange={(e) => runTag(e.target.value)}
            >
              <option value="" disabled>
                Tema…
              </option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
              <option value={NO_TOPIC}>Sin tema</option>
              <option value="auto">Automática (IA)</option>
            </select>
            <button type="button" className="h-9 px-2 text-sm text-foreground/60 hover:text-foreground" onClick={stopSelecting}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button type="button" className={bulkButton} disabled={filtered.length === 0} onClick={() => setSelecting(true)}>
              Seleccionar
            </button>
            {unread.ids.length > 0 ? (
              <button type="button" className={bulkButton} disabled={pending} onClick={() => setConfirmAll(true)}>
                Marcar todos como leídos ({unread.ids.length})
              </button>
            ) : null}
          </>
        )}
        {bulkError && !confirmAll ? <p className="text-sm text-red-600">{bulkError}</p> : null}
      </div>

      <LostInquiryModal
        open={losing}
        conversationIds={chosen.map((c) => c.id)}
        onClose={() => setLosing(false)}
        onDone={() => {
          setLosing(false);
          stopSelecting();
        }}
      />

      <Modal open={confirmAll} onClose={() => setConfirmAll(false)} title="Marcar todos como leídos">
        <p className="text-sm text-foreground/70">
          Se marca{unread.ids.length === 1 ? " 1 conversación" : `n ${unread.ids.length} conversaciones`}{" "}
          {remoteActive ? "de los resultados de la búsqueda (en todos los chats)" : q ? "de la vista actual (con la búsqueda aplicada)" : "de la vista actual"}{" "}
          y dejan de contar como sin responder, para todo el equipo.
          Si el cliente vuelve a escribir, aparecen de nuevo. Los que tienen una alerta (⚠) no se tocan.
        </p>
        {bulkError ? <p className="mt-2 text-sm text-red-600">{bulkError}</p> : null}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmAll(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button type="button" className="flex-1" onClick={() => runBulk(unread.ids, "read", unread.seenUntil)} disabled={pending || unread.ids.length === 0}>
            {pending ? "Marcando…" : "Marcar leídas"}
          </Button>
        </div>
      </Modal>

      {remoteActive ? (
        <p className="-mb-1 text-xs text-foreground/50">
          {remote.results.length === 0
            ? `Sin coincidencias para «${remote.q}» en ningún chat.${remote.q.length < MESSAGE_SEARCH_MIN ? " Con 3 letras o más busca también en los mensajes." : ""}`
            : `${remote.results.length}${remote.hasMore ? "+" : ""} chat${remote.results.length === 1 ? "" : "s"} para «${remote.q}» en todas las bandejas (también cerradas y postulaciones).`}
        </p>
      ) : null}

      {filtered.length === 0 ? (
        remoteActive ? null : (
          <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
            {waitingRemote ? "Buscando en todos los chats…" : "Sin coincidencias."}
          </p>
        )
      ) : (
        <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
          {items.map(({ c, messageId, snippet }) => {
            const stale = c.alerts.followUp && !c.followUpByTeam && isFollowUpStale(c.followUpAt, followUpStaleDays);
            const status = statusInfo(c.status);
            return (
            <li key={c.id}>
              <IntentLink
                href={
                  messageId
                    ? `/whatsapp/${c.id}?q=${encodeURIComponent(q)}&m=${encodeURIComponent(messageId)}`
                    : `/whatsapp/${c.id}`
                }
                onClick={(e) => {
                  if (!selecting) return;
                  e.preventDefault();
                  toggle(c.id);
                }}
                className={`flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-foreground/[0.03] ${
                  c.alerts.urgent ? "border-l-4 border-l-red-600" : ""
                } ${rowBackground(c)}`}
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
                    {isInternalChat(c) ? (
                      <span title={INTERNAL_CHAT_HELP}>
                        <Badge tone="neutral">Interno</Badge>
                      </span>
                    ) : c.category !== "job" ? (
                      <Badge tone={status.tone}>{status.label}</Badge>
                    ) : null}
                    {c.alerts.urgent ? (
                      <Badge tone="red">
                        ⚠ Urgente
                        {c.alerts.urgent === "alert_word" && c.alertTerm
                          ? ` · ${c.alertTerm}`
                          : c.alerts.urgent !== "manual"
                            ? ` · ${URGENT_REASON_LABEL[c.alerts.urgent]}`
                            : ""}
                      </Badge>
                    ) : null}
                    {c.alerts.transfer ? <Badge tone="red">🚩 Transferido</Badge> : null}
                    {c.alerts.followUp ? (
                      <Badge tone={stale ? "orange" : "blue"}>{stale ? "Seguimiento · vencido" : "Seguimiento"}</Badge>
                    ) : null}
                    {c.todayEvent ? (
                      <Badge tone="amber">
                        {c.todayEvent.kind === "pickup" ? "Retira" : "Devuelve"} hoy {formatTime(c.todayEvent.at)}
                      </Badge>
                    ) : null}
                    {c.category ? <Badge tone="neutral">{categoryInfo(c.category).short}</Badge> : null}
                    {c.openInquiry?.startDate ? (
                      <span className="text-xs font-medium text-foreground/60">
                        📅 {shortDate(c.openInquiry.startDate)}
                        {c.openInquiry.endDate ? ` al ${shortDate(c.openInquiry.endDate)}` : ""}
                      </span>
                    ) : null}
                    {remoteActive && c.archivedAt ? <Badge tone="neutral">Cerrada</Badge> : null}
                    {(archivedView || remoteActive) && c.archivedAt && c.archivedReason === "inactive" ? (
                      <Badge tone="neutral">Inactiva</Badge>
                    ) : null}
                    {c.botEnabled && c.botDelegatedAt ? <Badge tone="emerald">🤖 Bot a cargo</Badge> : null}
                    {globalBotEnabled && !c.botEnabled && !c.alerts.transfer ? (
                      <Badge tone="red">Bot apagado</Badge>
                    ) : null}
                  </div>
                  {snippet ? (
                    <p className="line-clamp-2 break-words text-sm text-foreground/70">
                      {snippet.map((part, j) =>
                        part.match ? (
                          <mark key={j} className="rounded bg-yellow-300/80 text-black dark:bg-yellow-500/50 dark:text-inherit">
                            {part.text}
                          </mark>
                        ) : (
                          <span key={j}>{part.text}</span>
                        ),
                      )}
                    </p>
                  ) : (
                    <p className="truncate text-sm text-foreground/60">{messagePreview(c.lastMessage)}</p>
                  )}
                  {openView && c.openInquiry ? (
                    <p className="text-xs text-foreground/60" suppressHydrationWarning>
                      Consultó hace {formatAge(c.openInquiry.openedAt)}
                      {c.openInquiry.startDate && dateToKey(c.openInquiry.startDate) < formatDateInput(new Date())
                        ? " · la fecha ya pasó"
                        : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                  <div className="flex items-center gap-1.5">
                    {c.lastMessageAt ? (
                      <span className="whitespace-nowrap text-xs text-foreground/50" title={formatDateTime(c.lastMessageAt)} suppressHydrationWarning>
                        {shortMoment(c.lastMessageAt)}
                      </span>
                    ) : null}
                    {!selecting ? (
                      <>
                        <ReadToggle unread={isUnread(c)} onToggle={() => toggleRead(c)} />
                        <PinToggle conversationId={c.id} pinned={c.pinnedAt != null} />
                      </>
                    ) : null}
                  </div>
                  {c.sla && c.sla.minutes > 0 ? (
                    <span
                      title="Tiempo sin respuesta, en horario de atención"
                      className={`whitespace-nowrap text-xs font-medium ${
                        c.sla.level === "late"
                          ? "text-red-600 dark:text-red-400"
                          : c.sla.level === "warn"
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-foreground/50"
                      }`}
                    >
                      ⏱ {formatMinutes(c.sla.minutes)}
                    </span>
                  ) : null}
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
              </IntentLink>
              {jobAttachments && c.category === "job" ? (
                <JobRow
                  conversationId={c.id}
                  status={c.jobStatus ?? "new"}
                  attachments={jobAttachments.filter((a) => a.conversationId === c.id)}
                />
              ) : null}
            </li>
            );
          })}
        </ul>
      )}
      {!q && moreHref ? (
        <div className="flex flex-col items-center gap-1.5">
          {/* Mismo scroll y misma lista: el refresco automático y volver de un chat conservan lo cargado (va en la URL). */}
          <Link href={moreHref} scroll={false} replace prefetch={false} className={`${bulkButton} inline-flex items-center`}>
            Ver más chats
          </Link>
          <p className="text-xs text-foreground/50">
            {filtered.length} de {total}
          </p>
        </div>
      ) : null}
      {remoteActive && remote.hasMore ? (
        <button type="button" className={`${bulkButton} self-center`} disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? "Buscando…" : "Ver más resultados"}
        </button>
      ) : null}
    </div>
  );
}

/** Atajo del listado: marcar leído / no leído sin abrir el chat. */
function ReadToggle({ unread, onToggle }: { unread: boolean; onToggle: () => void }) {
  const label = unread ? "Marcar como leído" : "Marcar como no leído";
  return (
    <button
      type="button"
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

/** Estado de la postulación y descarga de lo que mandó. Fuera del <Link> de la fila. */
function JobRow({ conversationId, status, attachments }: { conversationId: string; status: string; attachments: JobAttachment[] }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3.5 text-sm">
      <select
        aria-label="Estado de la postulación"
        value={status}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          start(async () => {
            await setJobStatus(conversationId, next);
          });
        }}
        className="h-9 rounded-lg border border-foreground/15 bg-background px-2 text-sm"
      >
        {JOB_STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      {attachments.length === 0 ? <span className="text-xs text-foreground/50">Sin archivos</span> : null}
      {attachments.map((a) =>
        a.media ? (
          <a
            key={a.id}
            href={`/api/media?key=${encodeURIComponent(a.media.storageKey)}&download=1&name=${encodeURIComponent(
              a.media.fileName ?? a.media.storageKey.split("/").pop()!,
            )}`}
            className="max-w-full truncate underline underline-offset-2"
          >
            {mediaLabel(a.media)}
            {a.media.fileName ? ` · ${a.media.fileName}` : ""} ↓
          </a>
        ) : null,
      )}
    </div>
  );
}
