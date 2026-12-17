"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rentalWebHoldStatus } from "@/lib/rental-web-hold/core";
import { webEditStatus } from "@/lib/web-order-edit/core";
import {
  publishRentalOnWebAction,
  retryRentalWebHoldAction,
  retryWebOrderEditAction,
} from "@/app/(app)/rentals/[id]/web-hold-actions";

type Hold = { webStatus: string; webError: string | null; wpOrderId: number | null };

const TONES = {
  ok: "border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300",
  pending: "border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-300",
  error: "border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-400",
  muted: "border-foreground/10 bg-foreground/[0.03] text-foreground/60",
} as const;

/**
 * Reserva manual en la web (v201): si su auto está ocupado en VikRentCar.
 * Sin publicación (reserva cargada antes de v201), ofrece publicarla.
 */
export function RentalWebHoldSection({ rentalId, hold }: { rentalId: string; hold: Hold | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  function run(action: (id: string) => Promise<{ error?: string }>) {
    setError(undefined);
    start(async () => {
      const res = await action(rentalId);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  if (!hold) {
    return (
      <div className={`flex flex-col gap-2 rounded-lg border p-3 text-sm ${TONES.muted}`}>
        <p>
          🌐 Esta reserva no está en la web: si también la cargaste en VikRentCar, no hace falta hacer nada. Si no, la web
          puede vender este auto en estas fechas.
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(publishRentalOnWebAction)}
          className="self-start text-sm font-semibold text-foreground underline underline-offset-2 disabled:opacity-50"
        >
          {pending ? "Bloqueando…" : "Bloquear el auto en la web"}
        </button>
        {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );
  }

  const view = rentalWebHoldStatus(hold);
  // Bloqueada sin problemas: no hace falta el cartel, la orden ya figura
  // debajo del nombre del cliente, igual que en una reserva de VikRentCar.
  if (view.tone === "ok") return null;
  const canRetry = hold.webStatus === "failed" || hold.webStatus === "pending";
  return (
    <div className={`flex flex-col gap-1.5 rounded-lg border p-3 text-sm ${TONES[view.tone]}`}>
      <p>🌐 {view.text}</p>
      {hold.webStatus === "failed" && (
        <p className="text-xs opacity-80">Se reintenta solo en cada sincronización (cada 15 min).</p>
      )}
      {canRetry && (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(retryRentalWebHoldAction)}
          className="self-start text-sm font-semibold underline underline-offset-2 disabled:opacity-50"
        >
          {pending ? "Reintentando…" : "Reintentar ahora"}
        </button>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

type WebEdit = { webStatus: string; webError: string | null; cancelRequested: boolean };

/**
 * Reserva de la web cambiada en Andes (v216): si su orden de VikRentCar ya
 * tiene las fechas, el auto y el total de Andes, o la cancelación.
 */
export function RentalWebEditSection({ rentalId, edit }: { rentalId: string; edit: WebEdit }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  function retry() {
    setError(undefined);
    start(async () => {
      const res = await retryWebOrderEditAction(rentalId);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  const view = webEditStatus(edit);
  const canRetry = edit.webStatus === "failed" || edit.webStatus === "pending";
  return (
    <div className={`flex flex-col gap-1.5 rounded-lg border p-3 text-sm ${TONES[view.tone]}`}>
      <p>🌐 {view.text}</p>
      {edit.webStatus === "failed" && (
        <p className="text-xs opacity-80">Se reintenta solo en cada sincronización (cada 15 min).</p>
      )}
      {canRetry && (
        <button
          type="button"
          disabled={pending}
          onClick={retry}
          className="self-start text-sm font-semibold underline underline-offset-2 disabled:opacity-50"
        >
          {pending ? "Reintentando…" : "Reintentar ahora"}
        </button>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
