"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  bookingLookupCommand,
  filterCommands,
  getCommands,
  chatLookupCommand,
  normalizeSearch,
  paletteLookupKey,
  parsePaletteLookup,
  type PaletteLookup,
  type PaletteSearchResponse,
} from "@/lib/command-palette";
import { SearchIcon } from "@/components/ui/icons";

/**
 * Paleta de comandos: Ctrl/⌘ + K abre un buscador para saltar a cualquier
 * sección sin recorrer la barra. Flechas para moverse, Enter para ir, Esc para
 * cerrar. El estado de abierto/cerrado vive en `AppNav` (lo comparten el atajo
 * y los botones del header); acá solo se monta el contenido cuando está
 * abierto, así la búsqueda y la selección arrancan limpias cada vez.
 */
export function CommandPalette({
  open,
  onClose,
  isAdmin,
}: {
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
}) {
  if (!open) return null;
  return <PaletteContent onClose={onClose} isAdmin={isAdmin} />;
}

function PaletteContent({ onClose, isAdmin }: { onClose: () => void; isAdmin: boolean }) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const activeRef = useRef<HTMLLIElement>(null);
  // Búsqueda de reservas (por N° o nombre del cliente) y de chats de WhatsApp
  // (por teléfono): va al servidor (ruta /api, no Server Action) con un
  // respiro para no consultar por cada tecla.
  const [lookup, setLookup] = useState<{ key: string; query: PaletteLookup; data: PaletteSearchResponse } | null>(
    null,
  );
  const [lookingUp, setLookingUp] = useState<string | null>(null);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupAbort = useRef<AbortController | null>(null);
  const palette = useMemo(() => parsePaletteLookup(query), [query]);
  const paletteKey = palette ? paletteLookupKey(palette) : null;

  useEffect(
    () => () => {
      if (lookupTimer.current) clearTimeout(lookupTimer.current);
      lookupAbort.current?.abort();
    },
    [],
  );

  function scheduleLookup(text: string) {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    lookupAbort.current?.abort();
    const parsed = parsePaletteLookup(text);
    const key = parsed ? paletteLookupKey(parsed) : null;
    if (!parsed || key == null || lookup?.key === key) {
      setLookingUp(null);
      return;
    }
    setLookingUp(key);
    lookupTimer.current = setTimeout(
      async () => {
        const controller = new AbortController();
        lookupAbort.current = controller;
        let data: PaletteSearchResponse = { rentals: [], chats: [], phoneRentals: [] };
        try {
          const res = await fetch(`/api/palette-search?q=${encodeURIComponent(text.trim())}`, {
            signal: controller.signal,
          });
          if (res.ok) data = await res.json();
        } catch {
          if (controller.signal.aborted) return;
        }
        setLookup({ key, query: parsed, data });
        setLookingUp((current) => (current === key ? null : current));
      },
      parsed.clientTerms ? 300 : 200,
    );
  }

  const results = useMemo(() => {
    const commands = filterCommands(getCommands(isAdmin), query);
    if (!palette || !lookup) return commands;
    if (palette.clientTerms) {
      // Por nombre, después de las secciones. Mientras llega la respuesta nueva
      // quedan las anteriores que siguen coincidiendo, así la lista no parpadea.
      const terms = palette.clientTerms;
      const bookings = lookup.query.clientTerms
        ? lookup.data.rentals.filter((r) => {
            const name = normalizeSearch(r.clientName);
            return terms.every((t) => name.includes(t));
          })
        : [];
      return [...commands, ...bookings.map(bookingLookupCommand)];
    }
    // Un N° o un teléfono va arriba: es lo que se buscó. Solo la respuesta de
    // eso: la reserva con ese N°, los chats y las reservas con ese teléfono.
    if (lookup.key !== paletteKey) return commands;
    return [
      ...lookup.data.rentals.map(bookingLookupCommand),
      ...lookup.data.chats.map(chatLookupCommand),
      ...(lookup.data.phoneRentals ?? []).map(bookingLookupCommand),
      ...commands,
    ];
  }, [isAdmin, query, palette, paletteKey, lookup]);
  const searching = paletteKey != null && lookingUp === paletteKey;
  const bookingNumber = palette?.number ?? null;
  const phoneSearch = palette?.phone != null;
  // Si la lista se achica al tipear, el índice no puede quedar afuera.
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, results]);

  function go(index: number) {
    const target = results[index];
    if (!target) return;
    onClose();
    router.push(target.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive(results.length ? (activeIndex + 1) % results.length : 0);
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive(results.length ? (activeIndex - 1 + results.length) % results.length : 0);
        break;
      case "Enter":
        // Con IME (composición) Enter confirma el texto, no navega.
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        go(activeIndex);
        break;
      case "Escape":
        e.preventDefault();
        onClose();
        break;
      case "Tab":
        // El único control es el buscador: que Tab no saque el foco del diálogo.
        e.preventDefault();
        break;
    }
  }

  // Portal a `document.body`: `AppNav` (y por lo tanto este componente) vive
  // dentro del <header> con `backdrop-blur` de `(app)/layout.tsx` — un
  // `backdrop-filter` distinto de `none` arma su propio containing block para
  // los descendientes `fixed`, así que sin el portal el overlay quedaba
  // recortado a la altura del header en vez de cubrir toda la pantalla.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscar sección"
        className="w-full max-w-lg overflow-hidden rounded-xl border border-foreground/10 bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-2 border-b border-foreground/10 px-4">
          <SearchIcon className="size-[18px] shrink-0 text-foreground/40" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results.length ? `${listId}-${activeIndex}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              scheduleLookup(e.target.value);
            }}
            placeholder="Ir a…  (caja, N° de reserva, cliente, teléfono)"
            // 16px: por debajo iOS hace zoom al enfocar el campo. El outline va
            // inline porque el `:focus-visible` global (sin layer) le gana a la
            // utilidad; acá el propio diálogo ya enmarca el único control.
            style={{ outline: "none" }}
            className="h-12 w-full bg-transparent text-base placeholder:text-foreground/40"
          />
          <kbd className="hidden shrink-0 rounded border border-foreground/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground/50 sm:block">
            Esc
          </kbd>
        </div>

        {results.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-foreground/50">
            {searching
              ? "Buscando…"
              : bookingNumber != null && phoneSearch
                ? `No hay una reserva #${bookingNumber} ni chats o reservas con ese teléfono.`
                : bookingNumber != null
                  ? `No hay una reserva #${bookingNumber}.`
                  : phoneSearch
                    ? "No hay chats ni reservas con ese número."
                    : `Sin resultados para «${query.trim()}».`}
          </p>
        ) : (
          <ul id={listId} role="listbox" aria-label="Secciones" className="max-h-[50vh] overflow-y-auto p-2">
            {results.map((cmd, i) => {
              const selected = i === activeIndex;
              return (
                <li
                  key={cmd.id}
                  id={`${listId}-${i}`}
                  ref={selected ? activeRef : undefined}
                  role="option"
                  aria-selected={selected}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(i)}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm ${
                    selected ? "bg-foreground/10 text-foreground" : "text-foreground/80"
                  }`}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{cmd.label}</span>
                    {cmd.detail && <span className="truncate text-xs text-foreground/50">{cmd.detail}</span>}
                  </span>
                  <span className={`shrink-0 text-xs text-foreground/40 ${cmd.detail ? "hidden sm:block" : ""}`}>
                    {cmd.group}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Botón de lupa del header (desktop y mobile). */
export function CommandPaletteButton({ onOpen, className = "" }: { onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Buscar sección"
      aria-haspopup="dialog"
      title="Buscar sección (Ctrl/⌘ K)"
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground/60 transition-colors hover:bg-foreground/5 hover:text-foreground ${className}`}
    >
      <SearchIcon />
    </button>
  );
}
