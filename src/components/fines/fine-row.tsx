"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { FormError, SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ChevronRightIcon } from "@/components/ui/icons";
import { FINE_STATUSES, FINE_STATUS_LABEL, FINE_STATUS_TONE, type FineStatus } from "@/lib/traffic-fines/status";
import type { FineItem } from "@/lib/traffic-fines/view";
import { deleteFine, setFineRental, updateFine } from "@/app/(app)/fines/actions";

const NO_RENTAL = "__none__";

/** Fila de una multa: lo esencial y, al tocarla, el detalle con estado, nota y reserva. */
export function FineRow({ fine, isAdmin }: { fine: FineItem; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm hover:bg-foreground/5 ${
          fine.status === "pending" ? "border-red-500/30 bg-red-500/5" : "border-foreground/10"
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{fine.vehicleLabel}</span>
            <Badge tone={FINE_STATUS_TONE[fine.status]}>{FINE_STATUS_LABEL[fine.status]}</Badge>
          </div>
          <span className="text-xs text-foreground/60">
            {fine.whenLabel} · {fine.jurisdictionLabel}
            {fine.amountLabel ? ` · ${fine.amountLabel}` : ""}
          </span>
          <span className={`truncate text-xs ${fine.rental ? "text-foreground/80" : "text-amber-700 dark:text-amber-400"}`}>
            {fine.rental
              ? `Reserva de ${fine.rental.clientName}`
              : fine.candidates.length > 1
                ? `${fine.candidates.length} reservas posibles: elegí una`
                : "Sin reserva (el auto no estaba alquilado)"}
          </span>
        </div>
        <ChevronRightIcon className="size-4 shrink-0 text-foreground/40" />
      </button>
      {open && <FineDetail fine={fine} isAdmin={isAdmin} onClose={() => setOpen(false)} />}
    </li>
  );
}

function FineDetail({ fine, isAdmin, onClose }: { fine: FineItem; isAdmin: boolean; onClose: () => void }) {
  const [status, setStatus] = useState<FineStatus>(fine.status);
  const [notes, setNotes] = useState(fine.notes ?? "");
  const [amount, setAmount] = useState(fine.amountInput);
  const [rentalChoice, setRentalChoice] = useState(fine.rental?.id ?? NO_RENTAL);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();

  const options = [...fine.rentalOptions];
  if (fine.rental && !options.some((o) => o.id === fine.rental!.id)) {
    options.unshift({ id: fine.rental.id, label: `${fine.rental.clientName} · ${fine.rental.periodLabel}` });
  }

  function save() {
    setError(undefined);
    start(async () => {
      const res = await updateFine(fine.id, { status, notes, amount });
      if ("error" in res) return setError(res.error);
      const chosen = rentalChoice === NO_RENTAL ? null : rentalChoice;
      if (chosen !== (fine.rental?.id ?? null)) {
        const r = await setFineRental(fine.id, chosen);
        if ("error" in r) return setError(r.error);
      }
      onClose();
    });
  }

  function remove() {
    start(async () => {
      const res = await deleteFine(fine.id);
      if ("error" in res) return setError(res.error);
      onClose();
    });
  }

  return (
    <Modal open onClose={onClose} title={`Acta ${fine.actaNumber}`} className="max-w-md">
      <div className="flex flex-col gap-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-foreground/60">Auto</dt>
          <dd>{fine.vehicleLabel}</dd>
          <dt className="text-foreground/60">Cuándo</dt>
          <dd>{fine.whenLabel}</dd>
          <dt className="text-foreground/60">Dónde</dt>
          <dd>
            {fine.jurisdictionLabel}
            {fine.place ? ` · ${fine.place}` : ""}
          </dd>
          {fine.description && (
            <>
              <dt className="text-foreground/60">Infracción</dt>
              <dd>{fine.description}</dd>
            </>
          )}
          <dt className="text-foreground/60">Cargada</dt>
          <dd>
            {fine.createdLabel}
            {fine.lastSeenLabel && fine.source === "auto" ? ` · vista en el portal ${fine.lastSeenLabel}` : ""}
          </dd>
        </dl>

        <section className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/50">Reserva</h3>
          {fine.rental ? (
            <Link href={`/rentals/${fine.rental.id}`} className="flex flex-col underline-offset-2 hover:underline">
              <span className="font-medium">{fine.rental.clientName}</span>
              <span className="text-xs text-foreground/60">
                {fine.rental.periodLabel}
                {fine.rental.clientPhone ? ` · ${fine.rental.clientPhone}` : ""}
              </span>
            </Link>
          ) : (
            <p className="text-amber-700 dark:text-amber-400">
              {fine.candidates.length > 1
                ? `El auto cambió de cliente ese día y la multa no tiene hora: ${fine.candidates.map((c) => c.label).join(" / ")}.`
                : "Ninguna reserva tenía el auto en ese momento."}
            </p>
          )}
          <p className="text-xs text-foreground/50">
            {fine.rentalSetByName ? `Elegida por ${fine.rentalSetByName}.` : "Asignada sola por auto, fecha y hora."}
          </p>
          <SelectField id={`rental-${fine.id}`} label="Cambiar reserva" value={rentalChoice} onChange={(e) => setRentalChoice(e.target.value)}>
            <option value={NO_RENTAL}>Sin reserva</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </SelectField>
        </section>

        <SelectField id={`status-${fine.id}`} label="Estado" value={status} onChange={(e) => setStatus(e.target.value as FineStatus)}>
          {FINE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {FINE_STATUS_LABEL[s]}
            </option>
          ))}
        </SelectField>
        {fine.statusChangedLabel && <p className="-mt-2 text-xs text-foreground/50">Último cambio: {fine.statusChangedLabel}</p>}
        <TextField
          id={`amount-${fine.id}`}
          label="Monto"
          inputMode="decimal"
          prefix="$"
          autoComplete="off"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          hint={fine.source === "auto" ? "Lo actualiza la consulta automática cada vez que vuelve a ver el acta." : undefined}
        />
        <TextareaField id={`notes-${fine.id}`} label="Nota" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />

        <FormError>{error}</FormError>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="button" onClick={save} disabled={pending} className="sm:flex-1">
            {pending ? "Guardando…" : "Guardar"}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending} className="sm:flex-1">
            Cerrar
          </Button>
        </div>
        {isAdmin &&
          (confirmDelete ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
              <span className="text-red-700 dark:text-red-400">¿Borrar esta multa?</span>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" className="h-9" onClick={() => setConfirmDelete(false)} disabled={pending}>
                  No
                </Button>
                <Button type="button" variant="danger" className="h-9" onClick={remove} disabled={pending}>
                  Borrar
                </Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="self-start text-xs text-red-600 underline">
              Borrar (cargada por error)
            </button>
          ))}
      </div>
    </Modal>
  );
}
