"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useActionState } from "react";
import { FormError } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { RentalPriceEditFields, type PriceEditProps } from "@/components/rentals/rental-price-edit-fields";
import { updateRentalPrice } from "../actions/update-price";
import type { FormState } from "../actions/schemas";

export type EditPriceFormProps = PriceEditProps & { rentalId: string; days: number; isActive: boolean; fromWeb: boolean };

/**
 * «Editar precio y extras» (v229): para cualquier reserva confirmada o
 * entregada. Desde v277 es la pestaña «Precio y extras» del ícono $ de la
 * reserva. En una manual de un auto de tercero el mismo bloque va dentro de
 * «Editar datos de pago y retiro» (`EditScheduleForm`), no acá.
 */
export function EditPriceForm({ rentalId, days, isActive, fromWeb, ...price }: EditPriceFormProps) {
  const [state, formAction] = useActionState<FormState, FormData>(updateRentalPrice, {});
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="rentalId" value={rentalId} />
      <RentalPriceEditFields key={String(price.initial.total)} {...price} days={days} />
      {isActive && (
        <p className="flex items-center gap-1.5 text-xs text-foreground/50">
          Ya entregado: el cambio queda en el historial y en el acta.
          <HelpTip>
            El cambio va al contrato. Si el cliente extiende el alquiler, usá el ícono de fechas de arriba → «Extender».
          </HelpTip>
        </p>
      )}
      {fromWeb && price.currency !== "usd" && (
        <p className="text-xs text-foreground/50">Viene de la web: el total nuevo se le pasa a la orden de VikRentCar.</p>
      )}
      {price.currency === "usd" && (
        <p className="flex items-center gap-1.5 text-xs text-foreground/50">
          Reserva en dólares.
          <HelpTip>
            Los extras de la web se pasan al dólar con que se pasó la reserva
            {fromWeb ? ", y el total no se le manda a la orden de VikRentCar (que sigue en pesos)" : ""}.
          </HelpTip>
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
  );
}
