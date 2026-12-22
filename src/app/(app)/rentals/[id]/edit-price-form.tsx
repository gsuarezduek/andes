"use client";

import { useActionState } from "react";
import { FormError } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { RentalPriceEditFields, type PriceEditProps } from "@/components/rentals/rental-price-edit-fields";
import { updateRentalPrice } from "../actions/update-price";
import type { FormState } from "../actions/schemas";

/**
 * «Editar precio y extras» (v229): para cualquier reserva confirmada o
 * entregada. En una manual de un auto de tercero el mismo bloque va dentro de
 * «Editar datos de pago y retiro» (`EditScheduleForm`), no acá.
 */
export function EditPriceForm({
  rentalId,
  days,
  isActive,
  fromWeb,
  ...price
}: PriceEditProps & { rentalId: string; days: number; isActive: boolean; fromWeb: boolean }) {
  const [state, formAction] = useActionState<FormState, FormData>(updateRentalPrice, {});
  return (
    <details className="rounded-xl border border-foreground/10">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-foreground/70">Editar precio y extras</summary>
      <form action={formAction} className="flex flex-col gap-4 border-t border-foreground/10 p-4">
        <input type="hidden" name="rentalId" value={rentalId} />
        <RentalPriceEditFields key={String(price.initial.total)} {...price} days={days} />
        {isActive && (
          <p className="text-xs text-foreground/50">
            El auto ya está entregado: el cambio va al contrato y queda en el historial y en el acta. Si el cliente
            extiende el alquiler, usá el ícono de fechas de arriba → «Extender».
          </p>
        )}
        {fromWeb && (
          <p className="text-xs text-foreground/50">
            Viene de la web: desde acá manda el precio de Andes, y el total nuevo se le pasa a la orden de VikRentCar.
          </p>
        )}
        <FormError>{state.error}</FormError>
        {state.ok && (
          <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
            Precio actualizado.
          </p>
        )}
        <SubmitButton pendingLabel="Guardando…">Guardar precio</SubmitButton>
      </form>
    </details>
  );
}
