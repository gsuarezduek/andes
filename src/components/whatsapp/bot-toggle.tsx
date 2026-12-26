"use client";

import { useOptimistic, useState, useTransition } from "react";
import { toggleConversationBot } from "@/app/(app)/whatsapp/actions";

/**
 * "Bot a cargo" (v185): un solo interruptor por chat. Prendido = delegado al
 * bot: contesta siempre, aunque el bot esté apagado para toda la cuenta, fuera
 * de horario y aunque alguien del equipo escriba (decisión del dueño); se
 * corta solo si el bot deriva. Apagado = lo atiende el equipo. Los chats que
 * nadie tocó siguen con el bot automático (chats nuevos, en horario, si el
 * bot de la cuenta está prendido). El interruptor se mueve al instante
 * (`useOptimistic`, v289); si el servidor falla, vuelve y muestra el error.
 */
export function BotToggle({
  conversationId,
  delegated,
  autoActive,
}: {
  conversationId: string;
  /** `botDelegatedAt` cargado y `botEnabled`. */
  delegated: boolean;
  /** Sin delegar, pero el bot automático de la cuenta puede contestar en este chat. */
  autoActive: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useOptimistic(delegated);

  const toggle = () =>
    start(async () => {
      setError(null);
      setOn(!delegated);
      const result = await toggleConversationBot(conversationId, !delegated);
      if (result.error) setError(result.error);
    });

  return (
    <span className="flex flex-col items-end gap-0.5">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={pending}
        onClick={toggle}
        title={
          on
            ? "El bot atiende este chat siempre (aunque esté apagado para la cuenta o fuera de horario). Tocá para que lo atienda el equipo."
            : `El bot toma este chat y lo continúa: contesta siempre, también fuera de horario, hasta que derive o le saques el control.${
                autoActive ? " Ahora lo atiende el bot automático (chats nuevos, en horario)." : ""
              }`
        }
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
          on
            ? "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-400"
            : "bg-foreground/10 text-foreground/70 hover:bg-foreground/15"
        }`}
      >
        <span
          aria-hidden
          className={`relative inline-block h-3.5 w-6 rounded-full transition-colors ${
            on ? "bg-emerald-600" : "bg-foreground/30"
          }`}
        >
          <span
            className={`absolute top-0.5 size-2.5 rounded-full bg-white transition-all ${on ? "left-3" : "left-0.5"}`}
          />
        </span>
        🤖 Bot a cargo
      </button>
      {error ? (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      ) : null}
    </span>
  );
}
