"use client";

import { useState, useTransition } from "react";
import { revokeApiToken } from "./actions";

export function RevokeApiTokenButton({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  function revoke() {
    if (!window.confirm(`¿Revocar «${name}»? Lo que lo use deja de tener acceso en el acto.`)) return;
    setError(undefined);
    startTransition(async () => {
      const result = await revokeApiToken(id);
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={revoke}
        disabled={pending}
        className="self-start text-xs font-medium text-red-600 disabled:opacity-50 dark:text-red-400"
      >
        {pending ? "Revocando…" : "Revocar"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
