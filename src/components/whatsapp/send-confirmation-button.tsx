"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { sendBookingConfirmation } from "@/app/(app)/whatsapp/actions";
import {
  CONFIRMATION_LINK_DAYS,
  CONFIRMATION_LOCALES,
  confirmationLocaleLabels,
  getConfirmationDictionary,
  type ConfirmationLocale,
} from "@/lib/booking-confirmation/dictionary";

/**
 * "Enviar comprobante" en la ficha de la reserva del chat: le manda al cliente
 * el PDF de la confirmación (v173) como documento, con un texto en su idioma.
 * Pide confirmación antes de enviar (va al cliente). Con la ventana de 24 h
 * cerrada no se puede: WhatsApp solo deja mandar plantillas.
 */
export function SendConfirmationButton({
  conversationId,
  rentalId,
  number,
  suggestedLocale,
  windowOpen,
}: {
  conversationId: string;
  rentalId: string;
  number: string;
  suggestedLocale: ConfirmationLocale;
  windowOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [locale, setLocale] = useState<ConfirmationLocale>(suggestedLocale);
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  function openModal() {
    setLocale(suggestedLocale);
    setError(undefined);
    setSent(false);
    setOpen(true);
  }

  function send() {
    setError(undefined);
    start(async () => {
      const res = await sendBookingConfirmation(conversationId, rentalId, locale);
      if (res.error) {
        setError(res.error);
        return;
      }
      setSent(true);
      setOpen(false);
    });
  }

  if (!windowOpen) {
    return (
      <p className="text-xs text-foreground/50">
        Para enviar el comprobante, el cliente tiene que haber escrito en las últimas 24 h.
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="h-10 rounded-lg border border-foreground/15 px-3 text-sm font-semibold hover:bg-foreground/5"
      >
        {sent ? "✓ Comprobante enviado · enviar de nuevo" : "Enviar comprobante por WhatsApp"}
      </button>
      <Modal open={open} onClose={pending ? undefined : () => setOpen(false)} title="Enviar comprobante">
        <div className="flex flex-col gap-4 text-sm">
          <p className="text-foreground/70">
            Se le manda al cliente el PDF de la reserva N.º {number} por este chat.
          </p>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium text-foreground/80">Idioma</legend>
            <div className="flex gap-2">
              {CONFIRMATION_LOCALES.map((l) => (
                <label
                  key={l}
                  className={`flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg border text-sm ${
                    locale === l ? "border-foreground bg-foreground text-background" : "border-foreground/15"
                  }`}
                >
                  <input
                    type="radio"
                    name="confirmation-locale"
                    value={l}
                    checked={locale === l}
                    onChange={() => setLocale(l)}
                    className="sr-only"
                  />
                  {confirmationLocaleLabels[l]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="rounded-lg bg-foreground/[0.04] px-3 py-2">
            <p className="font-medium">📄 confirmacion-{number}-{locale}.pdf</p>
            <p className="mt-1 text-foreground/70">{getConfirmationDictionary(locale).whatsappCaption(number)}</p>
            <p className="mt-1 break-words text-foreground/70">
              {getConfirmationDictionary(locale).whatsappLink("(link al PDF)", CONFIRMATION_LINK_DAYS)}
            </p>
          </div>
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setOpen(false)} className="flex-1">
              Cancelar
            </Button>
            <Button type="button" disabled={pending} onClick={send} className="flex-1">
              {pending ? "Enviando…" : "Enviar"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
