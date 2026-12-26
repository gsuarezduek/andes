"use client";

import { useState, useTransition } from "react";
import { revokeApiToken } from "./actions";

/** Revocar pide confirmar en la misma fila (antes `window.confirm`, v287). */
export function RevokeApiTokenButton({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  function revoke() {
    setError(undefined);
    startTransition(async () => {
      const result = await revokeApiToken(id);
      if (result.error) setError(result.error);
      else setConfirming(false);
    });
  }

  if (confirming) {
    return (
      <div role="alertdialog" aria-label={`Revocar ${name}`} className="flex flex-col gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs">
        <p>
          ¿Revocar «{name}»? Lo que lo use deja de tener acceso en el acto.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={revoke}
            disabled={pending}
            className="font-semibold text-red-600 disabled:opacity-50 dark:text-red-400"
          >
            {pending ? "Revocando…" : "Sí, revocar"}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => setConfirming(false)}
            disabled={pending}
            className="font-medium text-foreground/60 disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
        {error && <span className="text-red-600">{error}</span>}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      className="self-start text-xs font-medium text-red-600 dark:text-red-400"
    >
      Revocar
    </button>
  );
}
