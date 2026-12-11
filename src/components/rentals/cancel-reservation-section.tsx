"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { cancelRental } from "@/app/(app)/rentals/actions/cancel";

/**
 * Cancelar una reserva que no se entregó (admin, v188): la deja como
 * "Cancelado" conservando pagos y notas, a diferencia de "Eliminar reserva".
 * Para las reservas vencidas sin entregar que avisa el Home.
 */
export function CancelReservationSection({
  rentalId,
  clientName,
  fromVikRentCar,
}: {
  rentalId: string;
  clientName: string;
  fromVikRentCar: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function handleCancel() {
    setError(undefined);
    start(async () => {
      const res = await cancelRental(rentalId, reason);
      if (res.error) setError(res.error);
    });
  }

  return (
    <details className="rounded-xl border border-amber-500/30">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-amber-700 dark:text-amber-400">
        Cancelar reserva
      </summary>
      <div className="flex flex-col gap-3 border-t border-amber-500/30 p-4">
        <p className="text-xs text-foreground/60">
          Para una reserva que no se va a entregar (el cliente no vino, se dio de baja). Queda como
          <strong> Cancelado</strong> con sus pagos y notas; no se borra.
          {fromVikRentCar
            ? " Si la orden sigue activa en VikRentCar, cancelala también ahí: la web sigue contando ese auto como ocupado."
            : null}
        </p>
        {confirming ? (
          <div className="flex flex-col gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
            <TextField
              id={`cancel-reason-${rentalId}`}
              label="Motivo (opcional)"
              placeholder="Ej: no se presentó"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={pending}
            />
            <p className="text-sm">
              ¿Cancelar la reserva de <strong>{clientName}</strong>?
            </p>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="text-xs text-foreground/50"
                disabled={pending}
              >
                Volver
              </button>
              <Button type="button" variant="danger" onClick={handleCancel} disabled={pending} className="ml-auto">
                {pending ? "Cancelando…" : "Sí, cancelar reserva"}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
            Cancelar reserva
          </Button>
        )}
      </div>
    </details>
  );
}
