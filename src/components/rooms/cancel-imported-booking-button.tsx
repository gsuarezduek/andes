"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { setImportedBookingCancelled } from "@/app/(app)/rooms/actions";

/**
 * Cancelar / restaurar a mano una estadía importada de Airbnb/Booking (solo
 * admins, v182). Para cancelaciones de último momento o no-shows que el sync
 * del iCal no detecta.
 */
export function CancelImportedBookingButton({
  bookingId,
  sourceLabel,
  cancelled,
  paymentsCount,
}: {
  bookingId: string;
  sourceLabel: string;
  /** Ya cancelada a mano: el botón pasa a "Restaurar". */
  cancelled: boolean;
  paymentsCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  function run() {
    setError(undefined);
    start(async () => {
      const res = await setImportedBookingCancelled(bookingId, !cancelled);
      if (res.error) {
        setError(res.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        {cancelled ? "Restaurar estadía" : "Marcar como cancelada"}
      </Button>
      <Modal
        open={open}
        onClose={() => (pending ? undefined : setOpen(false))}
        title={cancelled ? "Restaurar estadía" : "Marcar como cancelada"}
      >
        <div className="flex flex-col gap-3 text-sm">
          {cancelled ? (
            <p>La estadía vuelve a figurar como confirmada y ocupa sus noches en el Calendario.</p>
          ) : (
            <>
              <p>
                Usalo cuando el huésped canceló o no vino y {sourceLabel} no lo reflejó en el calendario. La estadía queda como
                cancelada, libera sus noches y el sync ya no la vuelve a confirmar.
              </p>
              {paymentsCount > 0 ? (
                <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-400">
                  Tiene {paymentsCount === 1 ? "1 movimiento" : `${paymentsCount} movimientos`} en Caja (cobros o garantías): no se
                  tocan. Si hay que devolver o anular algo, hacelo en Caja.
                </p>
              ) : null}
            </>
          )}
          {error ? <p className="text-red-600">{error}</p> : null}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="button" variant={cancelled ? "primary" : "danger"} disabled={pending} onClick={run}>
              {pending ? "Guardando…" : cancelled ? "Restaurar" : "Cancelar estadía"}
            </Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setOpen(false)}>
              Volver
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
