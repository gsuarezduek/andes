"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { DateField, FormError, SelectField, TextField, TextareaField } from "@/components/ui/fields";
import { FINE_JURISDICTIONS } from "@/lib/traffic-fines/jurisdictions";
import { createFine } from "@/app/(app)/fines/actions";

/**
 * Alta a mano de una multa (lo que se encontró en un portal con captcha, por
 * WhatsApp o en una notificación). Colapsada detrás de «+ Cargar multa».
 * La reserva no se elige acá: se asigna sola por auto + fecha y hora.
 */
export function FineForm({ vehicles }: { vehicles: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [error, setError] = useState<string>();
  const formRef = useRef<HTMLFormElement>(null);

  function close() {
    setDate("");
    setError(undefined);
    formRef.current?.reset();
    setOpen(false);
  }

  async function submit(formData: FormData) {
    setError(undefined);
    if (!date) {
      setError("Falta la fecha de la multa.");
      return;
    }
    const res = await createFine(formData);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    close();
  }

  if (!open) {
    return (
      <Button type="button" variant="secondary" className="w-fit" onClick={() => setOpen(true)}>
        + Cargar multa
      </Button>
    );
  }

  return (
    <form ref={formRef} action={submit} className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Cargar multa</h2>
        <button type="button" onClick={close} className="text-xs text-foreground/50">
          Cancelar
        </button>
      </div>

      <SelectField id="vehicleId" label="Auto" required defaultValue="">
        <option value="" disabled>
          Elegí el auto
        </option>
        {vehicles.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </SelectField>
      <SelectField id="jurisdiction" label="Jurisdicción" required defaultValue="">
        <option value="" disabled>
          Elegí dónde se hizo
        </option>
        {FINE_JURISDICTIONS.map((j) => (
          <option key={j.key} value={j.key}>
            {j.label}
          </option>
        ))}
      </SelectField>
      <TextField id="actaNumber" label="N° de acta" required maxLength={60} autoComplete="off" />
      <div className="grid grid-cols-2 gap-3">
        <DateField id="dateInput" label="Fecha" value={date} onChange={setDate} />
        <TextField id="time" label="Hora (si figura)" type="time" />
      </div>
      <input type="hidden" name="date" value={date} />
      <TextField id="place" label="Lugar" maxLength={300} placeholder="Ej. Av. San Martín y Garibaldi" />
      <TextField id="description" label="Infracción" maxLength={1000} placeholder="Ej. Exceso de velocidad" />
      <TextField id="amount" label="Monto" inputMode="decimal" prefix="$" autoComplete="off" />
      <TextareaField id="notes" label="Nota (opcional)" maxLength={2000} />

      <FormError>{error}</FormError>
      <SubmitButton pendingLabel="Guardando…">Guardar multa</SubmitButton>
    </form>
  );
}
