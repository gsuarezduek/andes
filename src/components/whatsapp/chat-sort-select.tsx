"use client";

import { useState, useTransition } from "react";
import { compactControlClass } from "@/components/ui/fields";
import { CHAT_SORTS, parseChatSort, type ChatSort } from "@/lib/whatsapp/list-sort";
import { setChatSort } from "@/app/(app)/whatsapp/actions";

/** "Ordenar por" de la lista de chats. Cambia al instante y la página se reordena al volver del servidor. */
export function ChatSortSelect({ sort }: { sort: ChatSort }) {
  const [value, setValue] = useState(sort);
  const [pending, startTransition] = useTransition();
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-sm text-foreground/60">
      <span className="hidden sm:inline">Ordenar por</span>
      <select
        aria-label="Ordenar por"
        value={value}
        disabled={pending}
        onChange={(e) => {
          const next = parseChatSort(e.target.value);
          setValue(next);
          startTransition(() => setChatSort(next));
        }}
        className={`${compactControlClass} h-9 text-foreground`}
      >
        {CHAT_SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}
