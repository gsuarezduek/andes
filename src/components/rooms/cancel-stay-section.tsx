"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { setImportedBookingCancelled, setManualBookingCancelled } from "@/app/(app)/rooms/actions";

/**
 * Cancelar / restaurar una estadía, al pie de la ficha: caja desplegable con
 * borde rojo y confirmación en el lugar, igual que «Eliminar reserva» en las
 * reservas de autos (`DangerZoneSection`).
 *
 * - `manual`: reserva cargada a mano (cualquier usuario).
 * - `imported`: Airbnb/Booking (solo admins, v182), para cancelaciones de
 *   último momento o no-shows que el sync del iCal no detecta. Restaurar solo
 *   deshace una cancelación hecha a mano.
 */
export function CancelStaySection({
  bookingId,
  kind,
  sourceLabel,
  cancelled,
  paymentsCount,
}: {
  bookingId: string;
  kind: "manual" | "imported";
  sourceLabel: string;
  /** Ya cancelada: la caja pasa a «Restaurar». */
  cancelled: boolean;
  paymentsCount: number;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  function run() {
    setError(undefined);
    start(async () => {
      if (kind === "imported") {
        const res = await setImportedBookingCancelled(bookingId, !cancelled);
        if (res.error) {
          setError(res.error);
          return;
        }
      } else {
        await setManualBookingCancelled(bookingId, !cancelled);
      }
      setConfirming(false);
      router.refresh();
    });
  }

  if (cancelled) {
    return (
      // `key` distinta en cada estado: sin esto React reusa el <details> y la
      // caja de «Restaurar» aparece ya abierta después de cancelar.
      <details key="restore" className="rounded-xl border border-foreground/10">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Restaurar estadía</summary>
        <div className="flex flex-col gap-3 border-t border-foreground/10 p-4">
          <p className="text-xs text-foreground/60">
            La estadía vuelve a figurar como confirmada y ocupa sus noches en el Calendario.
          </p>
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
          <Button type="button" variant="secondary" onClick={run} disabled={pending}>
            {pending ? "Guardando…" : "Restaurar estadía"}
          </Button>
        </div>
      </details>
    );
  }

  return (
    <details key="cancel" className="rounded-xl border border-red-500/20">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-red-700 dark:text-red-400">Cancelar estadía</summary>
      <div className="flex flex-col gap-3 border-t border-red-500/20 p-4">
        <p className="text-xs text-foreground/60">
          {kind === "imported"
            ? `Usalo cuando el huésped canceló o no vino y ${sourceLabel} no lo reflejó en el calendario. La estadía queda como cancelada, libera sus noches y el sync ya no la vuelve a confirmar. Se puede restaurar.`
            : "La estadía queda como cancelada y libera sus noches en el Calendario. Se puede restaurar."}
        </p>
        {paymentsCount > 0 ? (
          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            Tiene {paymentsCount === 1 ? "1 movimiento" : `${paymentsCount} movimientos`} en Caja (cobros o garantías): no se tocan.
            Si hay que devolver o anular algo, hacelo en Caja.
          </p>
        ) : null}
        {confirming ? (
          <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3">
            <p className="text-sm text-red-700 dark:text-red-400">¿Cancelar esta estadía?</p>
            {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
            <div className="mt-3 flex items-center gap-3">
              <button type="button" onClick={() => setConfirming(false)} className="text-xs text-foreground/50" disabled={pending}>
                Volver
              </button>
              <Button type="button" variant="danger" onClick={run} disabled={pending} className="ml-auto">
                {pending ? "Cancelando…" : "Sí, cancelar estadía"}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="danger" onClick={() => setConfirming(true)}>
            Cancelar estadía
          </Button>
        )}
      </div>
    </details>
  );
}
