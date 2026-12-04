"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { FormError, SelectField, TextField } from "@/components/ui/fields";
import { LOST_REASONS } from "@/lib/whatsapp/categories";
import { markInquiriesLost } from "@/app/(app)/whatsapp/actions";

/** Cerrar una o varias consultas como perdidas, con el motivo para las métricas. */
export function LostInquiryModal({
  open,
  conversationIds,
  onClose,
  onDone,
}: {
  open: boolean;
  conversationIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const count = conversationIds.length;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    start(async () => {
      const result = await markInquiriesLost(conversationIds, reason, note);
      if (result.error) {
        setError(result.error);
        return;
      }
      setReason("");
      setNote("");
      onDone();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={count === 1 ? "Marcar como perdida" : `Marcar ${count} como perdidas`}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <SelectField id="lostReason" label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} required>
          <option value="" disabled>
            Elegí un motivo
          </option>
          {LOST_REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </SelectField>
        <TextField id="lostNote" label="Detalle" hint="Opcional" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={pending || !reason || count === 0}>
            {pending ? "Guardando…" : "Marcar perdida"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
