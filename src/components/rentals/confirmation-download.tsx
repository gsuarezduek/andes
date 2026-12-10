import type { Language } from "@prisma/client";
import { buttonClass } from "@/components/ui/button";
import { CONFIRMATION_LOCALES, confirmationLocaleLabels } from "@/lib/booking-confirmation/dictionary";

/**
 * "Descargar confirmación (PDF)" para mandarle al cliente por WhatsApp. Un
 * GET común a la ruta del PDF (que responde como descarga): no hace falta
 * JavaScript ni Server Action, y no toca la reserva. El idioma arranca en el
 * de la reserva (es/en); el portugués se elige acá.
 */
export function ConfirmationDownload({ rentalId, language }: { rentalId: string; language: Language }) {
  return (
    <form method="get" action={`/api/rentals/${rentalId}/confirmation`} className="flex gap-2">
      <label htmlFor="confirmation-lang" className="sr-only">
        Idioma de la confirmación
      </label>
      <select
        id="confirmation-lang"
        name="lang"
        defaultValue={language}
        className="h-11 shrink-0 rounded-lg border border-foreground/15 bg-transparent px-2 text-sm outline-none focus:border-foreground/40"
      >
        {CONFIRMATION_LOCALES.map((l) => (
          <option key={l} value={l}>
            {confirmationLocaleLabels[l]}
          </option>
        ))}
      </select>
      <button type="submit" className={buttonClass("secondary", "flex-1")}>
        Descargar confirmación (PDF)
      </button>
    </form>
  );
}
