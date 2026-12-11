"use client";

import { useState, useTransition } from "react";
import { markConversationAnswered } from "@/app/(app)/whatsapp/actions";

/**
 * "Marcar como respondido" (v181): saca el chat de "Por responder" sin
 * mandarle nada al cliente, hasta que vuelva a escribir. Solo se muestra
 * mientras el chat cuenta como por responder (`owesReply`).
 */
export function MarkAnsweredButton({ conversationId, lastInboundAt }: { conversationId: string; lastInboundAt: Date }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="flex flex-col items-end gap-0.5">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await markConversationAnswered(conversationId, lastInboundAt.toISOString());
            if (result.error) setError(result.error);
          })
        }
        title="Sale de «Por responder» sin mandar ningún mensaje. Vuelve si el cliente escribe de nuevo."
        className="whitespace-nowrap rounded-full bg-blue-500/15 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-500/25 disabled:opacity-50 dark:text-blue-400"
      >
        {pending ? (
          "Marcando…"
        ) : (
          <>
            {/* En el celular, corto: así entra con el fijado y «Bot a cargo» en un renglón. */}
            <span className="sm:hidden">✓ Marcar respondido</span>
            <span className="hidden sm:inline">✓ Marcar como respondido</span>
          </>
        )}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      ) : null}
    </span>
  );
}
