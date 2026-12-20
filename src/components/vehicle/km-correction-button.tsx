"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextField, FormError } from "@/components/ui/fields";
import { correctInspectionKm } from "@/app/(app)/vehicles/[id]/km-correction-actions";

/**
 * "Corregir km" de una inspección firmada (solo admins, v259). La inspección
 * queda como se firmó; la corrección se guarda aparte con autor y motivo.
 */
export function KmCorrectionButton({
  inspectionId,
  signedKm,
  label,
  subtle = false,
}: {
  inspectionId: string;
  signedKm: number;
  /** Qué lectura es, para el título del modal: "Entrega del 09/11/2026". */
  label: string;
  /** Link discreto en vez de botón (el historial, donde va en cada fila). */
  subtle?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [km, setKm] = useState("");
  const [reason, setReason] = useState("Error de tipeo");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    setOpen(false);
    setKm("");
    setReason("Error de tipeo");
    setError(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(km.replace(/\D/g, ""));
    if (km.trim() === "" || !Number.isFinite(value)) {
      setError("Ingresá el kilometraje correcto.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await correctInspectionKm(inspectionId, { km: value, reason });
      if (res.error) setError(res.error);
      else close();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          subtle
            ? "shrink-0 py-1 text-xs text-foreground/50 underline hover:text-foreground"
            : "shrink-0 rounded-lg border border-foreground/15 px-3 py-1.5 text-xs font-semibold hover:bg-foreground/5"
        }
      >
        Corregir km
      </button>
      <Modal open={open} onClose={close} title="Corregir kilometraje">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-foreground/70">
            {label}: se firmó con <strong>{signedKm.toLocaleString("es-AR")} km</strong>. El acta queda como se firmó;
            el km corregido se usa en el gráfico, los km recorridos y Reportes.
          </p>
          <TextField
            id="correctedKm"
            label="Km correcto"
            inputMode="numeric"
            autoComplete="off"
            value={km}
            onChange={(e) => setKm(e.target.value)}
            suffix="km"
          />
          <TextField id="correctionReason" label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} />
          <FormError>{error}</FormError>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
