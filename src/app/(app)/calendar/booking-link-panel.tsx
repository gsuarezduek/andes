"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { CalendarQuoteBar } from "@/lib/calendar";
import { formatDateTime } from "@/lib/datetime";
import { releaseBookingHold } from "./actions";

/** Estado del link de reserva del bot dentro del detalle del presupuesto
 *  (v172): hasta cuándo bloquea el auto, si el cliente lo abrió, el link para
 *  copiar y "Liberar ahora". */
export function BookingLinkPanel({
  quoteId,
  link,
  onReleased,
}: {
  quoteId: string;
  link: NonNullable<CalendarQuoteBar["link"]>;
  onReleased: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const router = useRouter();
  const active = link.status === "active" && !link.isTest;

  function copy() {
    void navigator.clipboard.writeText(link.url).then(() => setCopied(true));
  }

  function release() {
    setError(undefined);
    startTransition(async () => {
      const res = await releaseBookingHold(quoteId);
      if (res.error) {
        setError(res.error);
        return;
      }
      onReleased();
      router.refresh();
    });
  }

  return (
    <div
      className={`rounded-lg border p-3 text-sm ${
        active ? "border-orange-500/40 bg-orange-500/10" : "border-foreground/15 bg-foreground/5"
      }`}
    >
      <p className="font-semibold">
        {link.isTest ? "Link de prueba del simulador" : active ? "🔒 Pendiente de pago" : "Link de reserva vencido"}
      </p>
      <p className="mt-1 text-foreground/70">
        {link.isTest
          ? "Lo generó una prueba en Bot → Probar: se ve en el calendario pero no bloquea el auto ni se vincula con reservas de la web. Borralo cuando quieras."
          : active
          ? `El bot mandó un link de reserva de la web. El auto queda bloqueado hasta ${link.holdUntil ? formatDateTime(link.holdUntil) : "—"}.`
          : "El auto ya no está bloqueado. Si el cliente reserva igual en la web, la reserva entra con el sync."}
      </p>
      <p className="mt-1 text-foreground/70">
        {link.openedAt ? `El cliente abrió el link el ${formatDateTime(link.openedAt)}.` : "El cliente todavía no abrió el link."}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded bg-foreground/5 px-2 py-1 text-xs">{link.url}</code>
        <button type="button" onClick={copy} className="shrink-0 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400">
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      {active ? (
        <Button type="button" variant="secondary" className="mt-3 w-full" onClick={release} disabled={pending}>
          {pending ? "Liberando…" : "Liberar ahora"}
        </Button>
      ) : null}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
