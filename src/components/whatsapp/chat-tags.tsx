"use client";

import { useState, useTransition } from "react";
import type { WhatsAppCategory, WhatsAppSource } from "@prisma/client";
import { SelectField, FormError } from "@/components/ui/fields";
import { CATEGORIES, SOURCES } from "@/lib/whatsapp/categories";
import { setSource, tagConversations } from "@/app/(app)/whatsapp/actions";

/** Tema y canal de origen del chat: los pone la IA y se corrigen acá. */
export function ChatTags({
  conversationId,
  category,
  categoryManual,
  source,
}: {
  conversationId: string;
  category: WhatsAppCategory | null;
  categoryManual: boolean;
  source: WhatsAppSource | null;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  function run(action: () => Promise<{ error?: string }>) {
    setError(undefined);
    start(async () => {
      const result = await action();
      setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <SelectField
        id="chatCategory"
        label="Tema"
        hint={categoryManual ? "Elegido a mano" : "Lo pone la IA"}
        value={category ?? ""}
        disabled={pending}
        onChange={(e) => {
          const value = e.target.value;
          run(() => tagConversations([conversationId], value === "auto" ? null : value));
        }}
      >
        {category ? null : (
          <option value="" disabled>
            Sin tema
          </option>
        )}
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
        {categoryManual ? <option value="auto">Que lo elija la IA</option> : null}
      </SelectField>
      <SelectField
        id="chatSource"
        label="Cómo nos conoció"
        value={source ?? ""}
        disabled={pending}
        onChange={(e) => {
          const value = e.target.value;
          run(() => setSource(conversationId, value));
        }}
      >
        <option value="">Directo</option>
        {SOURCES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </SelectField>
      <FormError>{error}</FormError>
    </div>
  );
}
