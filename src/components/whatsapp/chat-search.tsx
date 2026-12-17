"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { scrollToMessage } from "@/components/whatsapp/message-bubble";
import { searchSnippet } from "@/lib/whatsapp/chat-search";
import { quoteAuthor } from "@/lib/whatsapp/reply-quote";
import { formatDateTime } from "@/lib/datetime";
import type { HighlightPart } from "@/lib/highlight-match";

export type SearchableMessage = {
  id: string;
  direction: "in" | "out";
  body: string | null;
  fileName: string | null;
  createdAt: Date;
  sentByName: string | null;
  sentByBot: boolean;
  sentViaApp: boolean;
};

type Result = { message: SearchableMessage; snippet: HighlightPart[] };

/**
 * Buscador de mensajes del chat, en la barra de la derecha (v244), como el
 * de WhatsApp Web: la lista de coincidencias, del más nuevo al más viejo;
 * tocar una lleva al mensaje en el hilo. Enter va al siguiente resultado.
 * Busca en el texto y en el nombre de los archivos, sin tildes.
 * v250: viniendo del buscador de la bandeja, arranca con lo buscado
 * (`initialQuery`) y lleva al mensaje que coincidió (`focusMessageId`).
 */
export function ChatSearch({
  messages,
  initialQuery,
  focusMessageId,
}: {
  messages: SearchableMessage[];
  initialQuery?: string;
  focusMessageId?: string;
}) {
  const [query, setQuery] = useState(initialQuery ?? "");
  // Por id y no por posición: la lista cambia cuando llega un mensaje nuevo.
  const [activeId, setActiveId] = useState<string | null>(focusMessageId ?? null);
  const q = query.trim();

  // Después del salto al final del hilo al abrir el chat (`ScrollToBottom`, a los 200 ms).
  useEffect(() => {
    if (!focusMessageId) return;
    const t = setTimeout(() => scrollToMessage(focusMessageId), 400);
    return () => clearTimeout(t);
  }, [focusMessageId]);

  const results = useMemo((): Result[] => {
    if (q.length < 2) return [];
    return messages
      .flatMap((message): Result[] => {
        const text = [message.body, message.fileName].filter(Boolean).join(" · ");
        const snippet = text ? searchSnippet(text, q) : null;
        return snippet ? [{ message, snippet }] : [];
      })
      .reverse();
  }, [messages, q]);

  const active = results.findIndex((r) => r.message.id === activeId);

  function go(index: number) {
    const result = results[index];
    if (!result) return;
    setActiveId(result.message.id);
    scrollToMessage(result.message.id);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (results.length > 0) go(active === -1 ? 0 : (active + 1) % results.length);
    } else if (e.key === "Escape") {
      setQuery("");
      setActiveId(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground/40" />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveId(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Buscar en este chat…"
          aria-label="Buscar en este chat"
          className="h-10 w-full rounded-lg border border-foreground/15 bg-transparent pl-9 pr-3 text-base outline-none focus:border-foreground/40 sm:text-sm"
        />
      </div>
      {q.length >= 2 ? (
        <p className="text-xs text-foreground/50">
          {results.length === 0
            ? `Sin resultados para «${q}».`
            : `${results.length} mensaje${results.length === 1 ? "" : "s"}${results.length > 1 ? " · Enter para ir al siguiente" : ""}`}
        </p>
      ) : null}
      {results.length > 0 ? (
        <ul className="-mx-1 flex max-h-80 flex-col overflow-y-auto">
          {results.map((r, i) => (
            <li key={r.message.id}>
              <button
                type="button"
                onClick={() => go(i)}
                className={`w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-foreground/5 ${
                  active === i ? "bg-foreground/[0.07]" : ""
                }`}
              >
                <span className="block text-xs text-foreground/50">
                  {formatDateTime(r.message.createdAt)} · {quoteAuthor(r.message)}
                </span>
                <span className="line-clamp-3 break-words">
                  {r.snippet.map((part, j) =>
                    part.match ? (
                      <mark key={j} className="rounded bg-yellow-300/80 text-black dark:bg-yellow-500/50 dark:text-inherit">
                        {part.text}
                      </mark>
                    ) : (
                      <span key={j}>{part.text}</span>
                    ),
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
