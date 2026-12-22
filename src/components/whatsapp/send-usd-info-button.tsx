"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextareaField } from "@/components/ui/fields";
import { HOLD_REFRESH_ATTR } from "@/components/auto-refresh";
import { previewRentalUsdMessage, sendRentalUsdMessage } from "@/app/(app)/whatsapp/actions";
import { CONFIRMATION_LOCALES, confirmationLocaleLabels, type ConfirmationLocale } from "@/lib/booking-confirmation/dictionary";

/**
 * «Enviar en dólares» (v276): le manda al cliente, como texto por el chat, los
 * datos de la reserva con el precio pasado a dólares con el dólar de precios
 * de hoy. Antes muestra el mensaje para revisarlo (y corregirlo si hace
 * falta). La reserva no cambia. Con la ventana de 24 h cerrada no se puede.
 */
export function SendUsdInfoButton({
  conversationId,
  rentalId,
  suggestedLocale,
  windowOpen,
}: {
  conversationId: string;
  rentalId: string;
  suggestedLocale: ConfirmationLocale;
  windowOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [locale, setLocale] = useState<ConfirmationLocale>(suggestedLocale);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [loading, startLoading] = useTransition();
  const [sending, startSending] = useTransition();

  function load(next: ConfirmationLocale) {
    setLocale(next);
    setError(undefined);
    startLoading(async () => {
      const res = await previewRentalUsdMessage(conversationId, rentalId, next);
      setText(res.text ?? "");
      setError(res.error);
    });
  }

  function openModal() {
    setSent(false);
    setText("");
    setOpen(true);
    load(suggestedLocale);
  }

  function send() {
    setError(undefined);
    startSending(async () => {
      const res = await sendRentalUsdMessage(conversationId, rentalId, text);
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
        Para enviar la reserva en dólares, el cliente tiene que haber escrito en las últimas 24 h.
      </p>
    );
  }

  const busy = loading || sending;
  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="h-10 rounded-lg border border-foreground/15 px-3 text-sm font-semibold hover:bg-foreground/5"
      >
        {sent ? "✓ Enviada en dólares · enviar de nuevo" : "💵 Enviar la reserva en dólares"}
      </button>
      <Modal open={open} onClose={sending ? undefined : () => setOpen(false)} title="Enviar la reserva en dólares">
        <div className="flex flex-col gap-4 text-sm">
          <p className="text-foreground/70">
            El precio de la reserva pasado a dólares con el dólar de precios de hoy. La reserva sigue en pesos. Revisá el
            mensaje antes de enviarlo.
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
                    name="usd-info-locale"
                    value={l}
                    checked={locale === l}
                    disabled={busy}
                    onChange={() => load(l)}
                    className="sr-only"
                  />
                  {confirmationLocaleLabels[l]}
                </label>
              ))}
            </div>
          </fieldset>
          <div {...(text.trim() ? { [HOLD_REFRESH_ATTR]: "1" } : {})}>
            <TextareaField
              id="usd-info-text"
              label="Mensaje"
              value={loading ? "Armando el mensaje…" : text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
              rows={13}
              className="text-sm leading-relaxed"
            />
          </div>
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={sending} onClick={() => setOpen(false)} className="flex-1">
              Cancelar
            </Button>
            <Button type="button" disabled={busy || !text.trim()} onClick={send} className="flex-1">
              {sending ? "Enviando…" : "Enviar"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
