"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextField, TextareaField } from "@/components/ui/fields";
import { ConversationPicker } from "@/components/whatsapp/conversation-picker";
import type { ConversationPickerOption } from "@/lib/rental-quotes";
import type { CalendarQuoteBar } from "@/lib/calendar";
import { formatMoney } from "@/lib/contract";
import { adjustmentsIn, extrasIn, webAmountIn, type QuoteUsdPricing } from "@/lib/usd-pricing/quote";
import { QuoteCurrencyField } from "./quote-currency-field";
import { buildQuoteRange, quoteBillableDays, quotePricePerDay, splitQuoteRange } from "@/lib/quote-estimate";
import { updateQuote, deleteQuote } from "./actions";
import { sendQuoteWhatsApp } from "./quote-whatsapp-actions";
import type { PaymentPriceAdjustment } from "@/lib/quote-price-options";
import type { LongRentalTier } from "@/lib/long-rental-discount";
import { QuotePriceBox, QuoteRentWithTotal } from "./quote-per-day-box";
import { deliveryFeeToQuote, type LocationCatalog } from "@/lib/location-fees";
import { QuotePlaceFields, useQuotePlaces } from "./quote-place-fields";
import { BookingLinkPanel } from "./booking-link-panel";
import { ButtonLink } from "@/components/ui/button";
import { extrasForVehicle, type WebExtra } from "@/lib/rental-price";
import { ExtrasChecklist, extrasTotalFor, qtyFromChoices, type ExtraQty } from "@/components/rentals/price-parts";
import { quoteDayRent, quoteExtraChoices, quoteExtrasLabel, quoteExtrasTotal } from "@/lib/quote-extras";
import { newRentalHref } from "@/lib/new-rental-link";
import { DiscountField, EMPTY_DISCOUNT, type DiscountState } from "@/components/rentals/discount-field";
import { discountInputFromRaw } from "@/lib/agreed-discount";
import { quotePriceOptions } from "@/lib/quote-price-options";
import { parseAmount as parseMoney } from "@/lib/competitor-prices/quote-input";

/** «Pasar a reserva» (v230): abre el alta con todo lo del presupuesto. Los
 *  links del bot no: esos se reservan en la web y el sync los vincula. */
function ToRentalButton({ quoteId }: { quoteId: string }) {
  return (
    <ButtonLink href={newRentalHref({ quoteId })} className="w-full">
      📝 Pasar a reserva
    </ButtonLink>
  );
}

/** Botón "Enviar por WhatsApp" del presupuesto — se muestra en la vista de
 *  solo lectura y en la editable por igual (mandar el mensaje no modifica el
 *  presupuesto, así que no depende de `canEdit`). Solo dentro de la ventana
 *  de 24hs (ver `sendQuoteWhatsApp`); el aviso de "ventana cerrada" o "falta
 *  vincular conversación" se muestra en ámbar (es una instrucción, no un
 *  bug) y cualquier otra falla de envío, en rojo. */
function SendQuoteWhatsAppButton({ quoteId }: { quoteId: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ error?: string; kind?: string; sent?: boolean }>();

  function handleSend() {
    setResult(undefined);
    startTransition(async () => {
      setResult(await sendQuoteWhatsApp(quoteId));
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="secondary" onClick={handleSend} disabled={pending || result?.sent}>
        {pending ? "Enviando…" : result?.sent ? "Enviado ✓" : "Enviar por WhatsApp"}
      </Button>
      {result?.error ? (
        <p
          className={
            result.kind === "failed"
              ? "text-sm text-red-600"
              : "rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-sm text-amber-700 dark:text-amber-400"
          }
        >
          {result.error}
        </p>
      ) : null}
    </div>
  );
}

/** Detalle de un presupuesto ya cargado — se abre al tocar su barra. Editarlo
 *  sigue siendo solo de quien lo creó o un admin (mismo criterio que
 *  `assertCanEditTask`, ver `canEdit`); borrarlo es de cualquier usuario — el
 *  resto ve una vista de solo lectura con la misma opción de eliminar. */
export function QuoteDetailModal({
  quote,
  canEdit,
  conversationOptions,
  priceAdjustments,
  longRentalTiers,
  locationCatalog,
  wpCarId,
  isTruck,
  webExtras,
  usdPricing,
  onClose,
}: {
  quote: CalendarQuoteBar;
  canEdit: boolean;
  conversationOptions: ConversationPickerOption[];
  /** Descuentos/recargos por medio de pago de VikRentCar (ver `quotePriceOptions`). */
  priceAdjustments: PaymentPriceAdjustment[];
  /** Descuento por alquiler largo (Configuración → Condiciones, ver `quotePriceOptions`). */
  longRentalTiers: LongRentalTier[];
  /** Lugares y costos de traslado de VikRentCar (ver `quoteDeliveryFee`). */
  locationCatalog: LocationCatalog;
  /** Modelo de VikRentCar del auto: define qué lugares ofrece. */
  wpCarId: number | null;
  /** Camioneta: qué pack de km se ofrece en los extras. */
  isTruck: boolean;
  /** Opcionales de la web (v230). */
  webExtras: WebExtra[];
  /** Dólar de precios: en un presupuesto en dólares, traslado y extras de la web se pasan con él (v275). */
  usdPricing: QuoteUsdPricing;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const router = useRouter();

  const saved = splitQuoteRange(quote.startAt, quote.endAt);
  const initialConversation: ConversationPickerOption | null = quote.conversationId
    ? {
        id: quote.conversationId,
        phoneE164: quote.conversationLabel ?? "",
        customerName: null,
        label: quote.conversationLabel ?? "Conversación vinculada",
      }
    : null;
  const [conversation, setConversation] = useState<ConversationPickerOption | null>(initialConversation);
  const [startValue, setStartValue] = useState(saved.startDayKey);
  const [endValue, setEndValue] = useState(saved.endDayKey);
  const [pickupTime, setPickupTime] = useState(saved.pickupTime);
  const [returnTime, setReturnTime] = useState(saved.returnTime);
  const [totalValue, setTotalValue] = useState(quote.estimatedTotal != null ? String(quote.estimatedTotal) : "");

  const { startAt: liveStartAt, endAt: liveEndAt } =
    startValue && endValue
      ? buildQuoteRange(startValue, endValue, pickupTime || null, returnTime || null)
      : { startAt: quote.startAt, endAt: quote.endAt };
  const timesInvalid = liveEndAt.getTime() <= liveStartAt.getTime();
  const liveDays = timesInvalid ? 0 : quoteBillableDays(liveStartAt, liveEndAt);
  const perDay = quotePricePerDay(Number(totalValue.replace(",", ".")), liveDays);
  const savedDays = quoteBillableDays(quote.startAt, quote.endAt);
  const savedPerDay = quotePricePerDay(quote.estimatedTotal, savedDays);
  const savedFee = quote.deliveryFee ?? 0;
  // Moneda (v275): la del presupuesto guardado, no cambia al editar.
  const currency = quote.currency;
  const formatArs = (n: number | null | undefined) => formatMoney(n, currency);
  const adjustments = adjustmentsIn(priceAdjustments, currency, usdPricing.rate);
  const places = useQuotePlaces(locationCatalog, wpCarId, Math.max(1, liveDays), quote, {
    currency,
    fromArs: (ars) => webAmountIn(ars, currency, usdPricing.rate),
  });
  // Un presupuesto anterior a los lugares no muestra "Oficina" hasta que se
  // edite: no se sabe dónde era.
  const showPlaces = editing || quote.pickupPlaceId != null;
  const liveFee = showPlaces ? places.fee : 0;
  // Extras (v230): guardados con su importe; al editar se recalculan con los días.
  const extras = extrasIn(extrasForVehicle(webExtras, isTruck), currency, usdPricing.rate);
  const [extraQty, setExtraQty] = useState<ExtraQty>(() => qtyFromChoices(quoteExtraChoices(quote.extras)));
  const savedExtras = quoteExtrasTotal(quote.extras);
  const liveTotal = Number(totalValue.replace(",", "."));
  const dayRent = quoteDayRent(liveTotal, Math.max(1, liveDays), longRentalTiers);
  const liveExtras = editing ? extrasTotalFor(extras, extraQty, Math.max(1, liveDays), dayRent) : savedExtras;
  // Descuento acordado (v249).
  const [discountState, setDiscountState] = useState<DiscountState>(() =>
    quote.discount
      ? { mode: quote.discount.mode, raw: String(quote.discount.value), label: null }
      : EMPTY_DISCOUNT,
  );
  const parsedDiscount = discountInputFromRaw(discountState.mode, discountState.raw, null, parseMoney);
  const liveDiscount = parsedDiscount === "invalid" ? null : parsedDiscount;
  const liveRent = Number(totalValue.replace(",", "."));
  const discountPreview =
    Number.isFinite(liveRent) && liveRent > 0
      ? (quotePriceOptions(liveRent, Math.max(1, liveDays), [], liveFee + liveExtras, longRentalTiers, liveDiscount, currency)[0]
          ?.manualDiscount ?? 0)
      : 0;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (parsedDiscount === "invalid") {
      setError("Revisá el descuento.");
      return;
    }
    setError(undefined);
    const data = new FormData(e.currentTarget);
    data.set("vehicleId", quote.vehicleId);
    if (conversation) data.set("conversationId", conversation.id);
    startTransition(async () => {
      try {
        const res = await updateQuote(quote.quoteId, data);
        if (res.error) {
          setError(res.error);
          return;
        }
        onClose();
        router.refresh();
      } catch {
        setError("No se pudo guardar el cambio.");
      }
    });
  }

  function handleDelete() {
    startTransition(async () => {
      try {
        await deleteQuote(quote.quoteId);
        onClose();
        router.refresh();
      } catch {
        setError("No se pudo eliminar el presupuesto.");
      }
    });
  }

  // Un link de reserva del bot (v172) no se edita: el link ya lleva fechas,
  // horarios y lugares fijos. Se ve en solo lectura (se puede liberar o borrar).
  if (!canEdit || quote.link) {
    return (
      <Modal open onClose={onClose} title="Presupuesto" className="max-w-sm">
        <div className="flex flex-col gap-2 text-sm">
          {quote.link ? <BookingLinkPanel quoteId={quote.quoteId} link={quote.link} onReleased={onClose} /> : null}
          <p className="font-semibold">{quote.clientName ?? "Sin nombre de cliente"}</p>
          {quote.estimatedTotal != null ? (
            <p>
              Total estimado{priceAdjustments.length > 0 || longRentalTiers.length > 0 ? " (precio de lista)" : ""}: {formatArs(quote.estimatedTotal)}
              {currency === "usd" ? " · en dólares" : ""}
            </p>
          ) : null}
          {quote.pickupPlaceName || quote.returnPlaceName ? (
            <p className="text-foreground/60">
              Retiro en {quote.pickupPlaceName ?? "—"} · Devolución en {quote.returnPlaceName ?? "—"}
              {savedFee > 0
                ? ` · Traslado ${formatArs(savedFee)}`
                : deliveryFeeToQuote(quote.pickupPlaceName, quote.returnPlaceName, savedFee)
                  ? " · Traslado a cotizar"
                  : ""}
            </p>
          ) : null}
          {quote.extras.length > 0 ? (
            <p className="text-foreground/60">Extras: {quoteExtrasLabel(quote.extras)} · {formatArs(savedExtras)}</p>
          ) : null}
          {savedPerDay != null && quote.estimatedTotal != null ? (
            <QuotePriceBox
              total={quote.estimatedTotal}
              days={savedDays}
              adjustments={adjustments}
              longRentalTiers={longRentalTiers}
              deliveryFee={savedFee}
              extrasTotal={savedExtras}
              discount={quote.discount}
              currency={currency}
            />
          ) : null}
          {saved.pickupTime || saved.returnTime ? (
            <p className="text-foreground/60">
              Retiro {saved.pickupTime || "—"} · Devolución {saved.returnTime || "—"}
            </p>
          ) : null}
          <p className="text-foreground/60">
            {quote.createdByName ? `Cargado por ${quote.createdByName}` : "Cargado por un compañero"}
          </p>
          {quote.conversationId ? (
            <Link href={`/whatsapp/${quote.conversationId}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
              🔗 Ver conversación de WhatsApp
            </Link>
          ) : null}
          {quote.note ? <p className="whitespace-pre-wrap border-t border-foreground/10 pt-2 text-foreground/80">{quote.note}</p> : null}
          {quote.conversationId ? <SendQuoteWhatsAppButton quoteId={quote.quoteId} /> : null}
          {!quote.link ? <ToRentalButton quoteId={quote.quoteId} /> : null}
          {error && <p className="text-sm text-red-600">{error}</p>}
          {/* Borrar un presupuesto está abierto a cualquier usuario (a
              diferencia de editarlo, que sigue siendo solo de quien lo creó
              o un admin) — decisión del dueño. */}
          {confirmDelete ? (
            <div key="confirm-delete" className="rounded-lg border border-red-500/30 bg-red-500/5 p-3">
              <p className="text-sm text-red-700 dark:text-red-400">¿Eliminar este presupuesto?</p>
              <div className="mt-2 flex gap-2">
                <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)} disabled={pending}>
                  Cancelar
                </Button>
                <Button type="button" className="flex-1 bg-red-600 hover:bg-red-700" onClick={handleDelete} disabled={pending}>
                  {pending ? "Eliminando…" : "Sí, eliminar"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmDelete(true)}>
                Eliminar
              </Button>
              <Button type="button" className="flex-1" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Presupuesto" className="max-w-md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <fieldset disabled={!editing} className="contents">
          <div className="grid grid-cols-2 gap-3">
            <TextField id="startDate" label="Desde" type="date" value={startValue} onChange={(e) => setStartValue(e.target.value)} />
            <TextField id="endDate" label="Hasta" type="date" value={endValue} onChange={(e) => setEndValue(e.target.value)} />
          </div>
          <details className="rounded-lg border border-foreground/10 p-3 text-sm" open={Boolean(pickupTime || returnTime)}>
            <summary className="cursor-pointer select-none font-medium text-foreground/70">
              Horarios de retiro/devolución (opcional)
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <TextField
                id="pickupTime"
                label="Hora de retiro"
                type="time"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
              />
              <TextField
                id="returnTime"
                label="Hora de devolución"
                type="time"
                value={returnTime}
                onChange={(e) => setReturnTime(e.target.value)}
              />
            </div>
            {timesInvalid ? (
              <p className="mt-2 text-xs font-medium text-red-600">La devolución tiene que ser posterior al retiro.</p>
            ) : pickupTime || returnTime ? (
              <p className="mt-2 text-xs text-foreground/60">
                Con esos horarios se factura <span className="font-semibold">{liveDays}</span> día
                {liveDays === 1 ? "" : "s"}.
              </p>
            ) : null}
          </details>
          {currency === "usd" ? (
            <QuoteCurrencyField currency={currency} pricing={usdPricing} startKey={startValue || saved.startDayKey} />
          ) : null}
          {showPlaces ? <QuotePlaceFields places={places} /> : null}
          {editing ? (
            <ExtrasChecklist
              extras={extras}
              qty={extraQty}
              onChange={setExtraQty}
              days={Math.max(1, liveDays)}
              dayRent={dayRent}
              label="Extras (opcional)"
              currency={currency}
            />
          ) : quote.extras.length > 0 ? (
            <p className="text-sm text-foreground/70">
              Extras: {quoteExtrasLabel(quote.extras)} · {formatArs(savedExtras)}
            </p>
          ) : null}
          <QuoteRentWithTotal
            field={
              <TextField
                id="estimatedTotal"
                label={`${liveFee > 0 || liveExtras > 0 || liveDiscount ? "Alquiler del auto" : "Total estimado"}${priceAdjustments.length > 0 || longRentalTiers.length > 0 ? " (precio de lista)" : ""}`}
                type="text"
                inputMode="decimal"
                prefix={currency === "usd" ? "US$" : "$"}
                value={totalValue}
                onChange={(e) => setTotalValue(e.target.value)}
              />
            }
            rent={liveRent}
            days={liveDays}
            deliveryFee={liveFee}
            extrasTotal={liveExtras}
            longRentalTiers={longRentalTiers}
            discount={liveDiscount}
            currency={currency}
          />
          {editing || quote.discount ? (
            <DiscountField
              value={discountState}
              onChange={setDiscountState}
              amount={discountPreview}
              currency={currency}
              error={parsedDiscount === "invalid" ? "Un número (el % entre 0 y 100)." : undefined}
              hint={editing ? "Opcional. Sobre todo lo que paga (alquiler, traslado y extras)." : undefined}
            />
          ) : null}
          {perDay != null ? (
            <QuotePriceBox
              total={Number(totalValue.replace(",", "."))}
              days={liveDays}
              adjustments={adjustments}
              longRentalTiers={longRentalTiers}
              deliveryFee={liveFee}
              extrasTotal={liveExtras}
              discount={liveDiscount}
              currency={currency}
            />
          ) : null}
          <TextField id="clientName" label="Cliente" hint="Opcional" type="text" defaultValue={quote.clientName ?? ""} />
          <TextareaField id="note" label="Nota" hint="Opcional" defaultValue={quote.note ?? ""} />
          {editing ? (
            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground/80">Conversación de WhatsApp</p>
              <ConversationPicker options={conversationOptions} selected={conversation} onPick={setConversation} />
            </div>
          ) : quote.conversationId ? (
            <Link href={`/whatsapp/${quote.conversationId}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
              🔗 Ver conversación de WhatsApp
            </Link>
          ) : null}
        </fieldset>

        {!editing && quote.conversationId ? <SendQuoteWhatsAppButton quoteId={quote.quoteId} /> : null}
        {!editing ? <ToRentalButton quoteId={quote.quoteId} /> : null}

        <p className="text-xs text-foreground/45">
          {quote.createdByName ? `Cargado por ${quote.createdByName}` : "Cargado por un compañero"}
        </p>

        {error && <p className="text-sm text-red-600">{error}</p>}

        {confirmDelete ? (
          <div key="confirm-delete" className="rounded-lg border border-red-500/30 bg-red-500/5 p-3">
            <p className="text-sm text-red-700 dark:text-red-400">¿Eliminar este presupuesto?</p>
            <div className="mt-2 flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="button" className="flex-1 bg-red-600 hover:bg-red-700" onClick={handleDelete} disabled={pending}>
                {pending ? "Eliminando…" : "Sí, eliminar"}
              </Button>
            </div>
          </div>
        ) : editing ? (
          // `key` distinto del bloque de abajo a propósito: sin esto, React
          // reutiliza el mismo <button> de "Editar" (type="button") para
          // "Guardar cambios" (type="submit") — mutar el type en el mismo
          // click que lo activó hacía que el navegador tratara ese click
          // como un submit real del form, guardando y cerrando el modal
          // antes de que el empleado llegara a tocar nada.
          <div key="editing-actions" className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" className="flex-1" disabled={pending || timesInvalid}>
              {pending ? "Guardando…" : "Guardar cambios"}
            </Button>
          </div>
        ) : (
          <div key="default-actions" className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirmDelete(true)}>
              Eliminar
            </Button>
            <Button type="button" className="flex-1" onClick={() => setEditing(true)}>
              Editar
            </Button>
          </div>
        )}
      </form>
    </Modal>
  );
}
