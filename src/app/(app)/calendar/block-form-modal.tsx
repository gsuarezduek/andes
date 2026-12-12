"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { DateField, TextField } from "@/components/ui/fields";
import type { CalendarBlockBar } from "@/lib/calendar";
import { buildQuoteRange, splitQuoteRange } from "@/lib/quote-estimate";
import { formatDateTime } from "@/lib/datetime";
import { webBlockStatusLabel } from "@/lib/vehicle-blocks/core";
import { createBlockAction, releaseBlockAction, retryBlockAction, updateBlockAction } from "./block-actions";

/** Motivos de un toque (se pueden completar a mano). */
const QUICK_REASONS = ["Taller / service", "Uso propio", "Préstamo", "Reservado por fuera"];

type Target =
  | { kind: "new"; vehicleId: string; startKey: string; endKey: string }
  | { kind: "edit"; block: CalendarBlockBar };

/**
 * Bloqueo de un auto sin reserva (v198). Alta: se abre desde el presupuesto
 * del Calendario con los días ya elegidos. Edición: tocando la barra del
 * bloqueo (fechas, motivo, liberar y estado en la web). Sin horarios, ocupa
 * los días completos (mismo criterio que los presupuestos).
 */
export function BlockFormModal({
  target,
  vehicleLabel,
  inWeb,
  onClose,
}: {
  target: Target;
  vehicleLabel: string;
  /** El auto está en la web (modelo de VikRentCar): el bloqueo se publica allá también. */
  inWeb: boolean;
  onClose: () => void;
}) {
  const initial =
    target.kind === "edit"
      ? splitQuoteRange(target.block.startAt, target.block.endAt)
      : { startDayKey: target.startKey, endDayKey: target.endKey, pickupTime: "", returnTime: "" };
  const [startDate, setStartDate] = useState(initial.startDayKey);
  const [endDate, setEndDate] = useState(initial.endDayKey);
  const [startTime, setStartTime] = useState(initial.pickupTime);
  const [endTime, setEndTime] = useState(initial.returnTime);
  const [reason, setReason] = useState(target.kind === "edit" ? target.block.reason : "");
  const [error, setError] = useState<string>();
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  const datesComplete = startDate.length === 10 && endDate.length === 10;
  const range = datesComplete ? buildQuoteRange(startDate, endDate, startTime || null, endTime || null) : null;
  const rangeInvalid = range != null && range.endAt.getTime() <= range.startAt.getTime();

  function run(action: () => Promise<{ ok: true } | { error: string }>, closeOnOk = true) {
    setError(undefined);
    start(async () => {
      const result = await action();
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
      if (closeOnOk) onClose();
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const data = new FormData();
    data.set("startDate", startDate);
    data.set("endDate", endDate);
    data.set("startTime", startTime);
    data.set("endTime", endTime);
    data.set("reason", reason);
    if (target.kind === "new") {
      data.set("vehicleId", target.vehicleId);
      run(() => createBlockAction(data));
    } else {
      run(() => updateBlockAction(target.block.blockId, data));
    }
  }

  const block = target.kind === "edit" ? target.block : null;
  const webTone =
    block?.webStatus === "synced"
      ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400"
      : block?.webStatus === "failed"
        ? "border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-400"
        : "border-foreground/10 bg-foreground/[0.03] text-foreground/70";

  return (
    <Modal open onClose={onClose} title={block ? "Bloqueo del auto" : "Bloquear auto"} className="max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3">
        <div className="rounded-lg border border-foreground/10 bg-foreground/[0.03] p-3 text-sm">
          <p className="font-semibold">{vehicleLabel}</p>
          <p className="text-foreground/60">
            {inWeb
              ? "Sin cliente ni pago. Se bloquea también en la web."
              : "Sin cliente ni pago. Este auto no está en la web: el bloqueo queda solo en Andes."}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <DateField id="blockStartDate" label="Desde" value={startDate} onChange={setStartDate} />
          <TextField
            id="blockStartTime"
            label="Hora"
            hint="Vacío = todo el día"
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
          />
          <DateField id="blockEndDate" label="Hasta" value={endDate} onChange={setEndDate} />
          <TextField
            id="blockEndTime"
            label="Hora"
            hint="Vacío = todo el día"
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
          />
        </div>
        {rangeInvalid ? <p className="text-xs font-medium text-red-600">El fin tiene que ser después del inicio.</p> : null}

        <div className="flex flex-col gap-2">
          <TextField
            id="blockReason"
            label="Motivo"
            type="text"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  reason === r
                    ? "border-slate-600 bg-slate-600 text-white"
                    : "border-foreground/15 text-foreground/70 hover:bg-foreground/5"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {block ? (
          <div className={`rounded-lg border p-2.5 text-xs ${webTone}`}>
            <p className="font-medium">{webBlockStatusLabel(block.webStatus, false)}</p>
            {block.webError ? <p className="mt-0.5">{block.webError}</p> : null}
            {block.wpOrderId ? <p className="mt-0.5 opacity-80">Orden #{block.wpOrderId} en VikRentCar</p> : null}
            {block.webStatus === "failed" || block.webStatus === "pending" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => retryBlockAction(block.blockId), false)}
                className="mt-1.5 font-semibold underline underline-offset-2 disabled:opacity-50"
              >
                {pending ? "Reintentando…" : "Reintentar ahora"}
              </button>
            ) : null}
          </div>
        ) : null}

        {block ? (
          <p className="text-xs text-foreground/50">
            Cargado por {block.createdByName ?? "—"} el {formatDateTime(block.createdAt)}
          </p>
        ) : null}

        {error ? <p className="text-sm text-red-600">{error}</p> : null}

        {confirmRelease && block ? (
          <div className="flex flex-col gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
            <p className="text-sm">
              ¿Liberar el auto? Queda disponible{inWeb ? " también en la web" : ""} para esas fechas.
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmRelease(false)} disabled={pending}>
                No
              </Button>
              <Button
                type="button"
                variant="danger"
                className="flex-1"
                disabled={pending}
                onClick={() => run(() => releaseBlockAction(block.blockId))}
              >
                {pending ? "Liberando…" : "Sí, liberar"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={pending}>
                {block ? "Cerrar" : "Cancelar"}
              </Button>
              <Button type="submit" className="flex-1" disabled={pending || !datesComplete || rangeInvalid || !reason.trim()}>
                {pending ? "Guardando…" : block ? "Guardar" : "Bloquear"}
              </Button>
            </div>
            {block ? (
              <Button type="button" variant="secondary" onClick={() => setConfirmRelease(true)} disabled={pending}>
                Liberar auto
              </Button>
            ) : null}
          </div>
        )}
      </form>
    </Modal>
  );
}
