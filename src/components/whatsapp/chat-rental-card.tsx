import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { linkRental } from "@/app/(app)/whatsapp/actions";
import { formatDateTime, formatDate, formatTime } from "@/lib/datetime";
import { formatMoney } from "@/lib/contract";
import { CURRENCIES } from "@/lib/currency";
import { rentalStatusDisplay } from "@/lib/rental-ui";
import { vehicleDisplayName } from "@/lib/vehicle-ui";
import type { ChatRental } from "@/lib/whatsapp/chat-rentals";
import type { TodayEvent } from "@/lib/whatsapp/triage";
import { SendConfirmationButton } from "@/components/whatsapp/send-confirmation-button";
import { SendUsdInfoButton } from "@/components/whatsapp/send-usd-info-button";
import { confirmationNumber } from "@/lib/booking-confirmation/data";
import { suggestedConfirmationLocale } from "@/lib/booking-confirmation/dictionary";
import { webOrderNumber } from "@/lib/vikrentcar";

export function todayLabel(e: TodayEvent): string {
  return `${e.kind === "pickup" ? "Retira" : "Devuelve"} hoy ${formatTime(e.at)}`;
}

function vehicleOf(r: ChatRental): string {
  return r.vehicle ? vehicleDisplayName(r.vehicle) : (r.bookingModel ?? "Sin auto asignado");
}

const DT = "text-foreground/50";
const DD = "text-right";

function guaranteeText(r: ChatRental): string {
  const held = CURRENCIES.filter((c) => r.guaranteeHeld[c] > 0).map((c) => formatMoney(r.guaranteeHeld[c], c));
  if (held.length > 0) return `${held.join(" + ")} sin devolver`;
  return r.guaranteeTaken ? "Resuelta" : "Sin registrar";
}

/**
 * Ficha de la reserva del cliente dentro del chat: fechas, plata, garantía e
 * incidencias, y el botón para mandarle el comprobante (PDF) por el chat.
 */
export function ChatRentalCard({
  conversationId,
  rental: r,
  phoneE164,
  windowOpen,
}: {
  conversationId: string;
  rental: ChatRental;
  phoneE164: string;
  windowOpen: boolean;
}) {
  const { label, tone } = rentalStatusDisplay(r.status, r.bookingConfirmed);
  const { totalRef, paidSoFar, balance, currency } = r.payments;
  const incidents = [
    ...(r.overdue ? [r.status === "active" ? "Devolución vencida" : "Retiro vencido sin entregar"] : []),
    ...(r.newDamages.length > 0
      ? [`${r.newDamages.length === 1 ? "1 daño nuevo" : `${r.newDamages.length} daños nuevos`} en la devolución`]
      : []),
    ...r.pendingNotes.map((n) => `Nota: ${n.text}`),
  ];
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{vehicleOf(r)}</p>
          <p className="text-foreground/60">
            {r.clientName}
            {webOrderNumber(r) != null ? ` · #${webOrderNumber(r)}` : ""}
          </p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {r.today ? (
        <p className="rounded-lg bg-amber-500/15 px-3 py-2 font-semibold text-amber-800 dark:text-amber-300">{todayLabel(r.today)}</p>
      ) : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className={DT}>Retiro</dt>
        <dd className={DD}>
          {formatDateTime(r.startAt)}
          {r.bookingPickupPlace ? <span className="block text-foreground/60">{r.bookingPickupPlace}</span> : null}
        </dd>
        <dt className={DT}>Devolución</dt>
        <dd className={DD}>
          {formatDateTime(r.endAt)}
          {r.bookingReturnPlace ? <span className="block text-foreground/60">{r.bookingReturnPlace}</span> : null}
        </dd>
        {totalRef != null ? (
          <>
            <dt className={DT}>Total</dt>
            <dd className={DD}>{formatMoney(totalRef, currency)}</dd>
          </>
        ) : null}
        <dt className={DT}>Pagado</dt>
        <dd className={DD}>{paidSoFar != null ? formatMoney(paidSoFar, currency) : "Sin datos"}</dd>
        {balance != null ? (
          <>
            <dt className={DT}>Saldo</dt>
            <dd className={`${DD} font-semibold ${balance > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
              {balance > 0 ? formatMoney(balance, currency) : "Pagado"}
            </dd>
          </>
        ) : null}
        <dt className={DT}>Garantía</dt>
        <dd className={DD}>{guaranteeText(r)}</dd>
      </dl>
      <div>
        <p className={DT}>Incidencias</p>
        {incidents.length === 0 ? (
          <p>Ninguna</p>
        ) : (
          <ul className="list-disc pl-4">
            {incidents.map((text, i) => (
              <li key={i} className="break-words">
                {text}
              </li>
            ))}
          </ul>
        )}
      </div>
      {r.status !== "cancelled" ? (
        <>
          <SendConfirmationButton
            conversationId={conversationId}
            rentalId={r.id}
            number={confirmationNumber(r)}
            suggestedLocale={suggestedConfirmationLocale(r.language, phoneE164)}
            windowOpen={windowOpen}
          />
          {/* v276: con la ventana cerrada ya lo avisa el comprobante: no repetir el aviso. */}
          {windowOpen ? (
            <SendUsdInfoButton
              conversationId={conversationId}
              rentalId={r.id}
              suggestedLocale={suggestedConfirmationLocale(r.language, phoneE164)}
              windowOpen={windowOpen}
            />
          ) : null}
        </>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <Link href={`/rentals/${r.id}`} className="font-medium underline underline-offset-2">
          Abrir reserva
        </Link>
        <form action={linkRental.bind(null, conversationId, r.linked ? null : r.id)}>
          <button type="submit" className={r.linked ? "text-xs text-foreground/50 hover:text-red-600" : "font-medium underline underline-offset-2"}>
            {r.linked ? "Quitar vínculo" : "Vincular"}
          </button>
        </form>
      </div>
      {!r.linked ? <p className="text-xs text-foreground/50">Es del mismo teléfono que este chat.</p> : null}
    </div>
  );
}

/** Las demás reservas del mismo cliente, en una línea cada una. */
export function OtherRentals({ conversationId, rentals }: { conversationId: string; rentals: ChatRental[] }) {
  if (rentals.length === 0) return null;
  return (
    <details className="border-t border-foreground/10 pt-3 text-sm">
      <summary className="cursor-pointer text-foreground/60">
        {rentals.length === 1 ? "1 reserva más" : `${rentals.length} reservas más`} de este cliente
      </summary>
      <ul className="mt-2 flex flex-col gap-2">
        {rentals.map((r) => {
          const { label, tone } = rentalStatusDisplay(r.status, r.bookingConfirmed);
          return (
            <li key={r.id} className="flex items-center justify-between gap-2">
              <Link href={`/rentals/${r.id}`} className="min-w-0 hover:underline">
                {formatDate(r.startAt)} · {vehicleOf(r)}
              </Link>
              <span className="flex shrink-0 items-center gap-2">
                <Badge tone={tone}>{label}</Badge>
                {!r.linked ? (
                  <form action={linkRental.bind(null, conversationId, r.id)}>
                    <button type="submit" className="text-xs font-medium underline">
                      Vincular
                    </button>
                  </form>
                ) : (
                  <span className="text-xs text-foreground/50">Vinculada</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
