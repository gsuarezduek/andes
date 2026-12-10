"use client";

import { useRef } from "react";
import type { Language } from "@prisma/client";
import { CONFIRMATION_LOCALES, confirmationLocaleLabels } from "@/lib/booking-confirmation/dictionary";

/**
 * "Comprobante de la reserva" en el encabezado del detalle (debajo del
 * estado): despliega los tres idiomas y cada uno descarga el PDF de la
 * confirmación (ver `src/lib/booking-confirmation`) para mandarle al cliente.
 * Solo un link a la ruta del PDF: no toca la reserva. El idioma de la
 * reserva (es/en) va marcado.
 */
export function ConfirmationMenu({ rentalId, language }: { rentalId: string; language: Language }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="relative">
      <summary className="cursor-pointer list-none text-xs font-medium text-foreground/60 underline-offset-2 hover:text-foreground hover:underline [&::-webkit-details-marker]:hidden">
        Comprobante de la reserva ▾
      </summary>
      <div className="absolute right-0 z-20 mt-1 flex w-40 flex-col overflow-hidden rounded-lg border border-foreground/10 bg-background py-1 shadow-lg">
        {CONFIRMATION_LOCALES.map((l) => (
          <a
            key={l}
            href={`/api/rentals/${rentalId}/confirmation?lang=${l}`}
            download
            onClick={() => {
              if (ref.current) ref.current.open = false;
            }}
            className="px-3 py-2.5 text-sm hover:bg-foreground/5"
          >
            {confirmationLocaleLabels[l]}
            {l === language && <span className="ml-1 text-xs text-foreground/50">(reserva)</span>}
          </a>
        ))}
      </div>
    </details>
  );
}
