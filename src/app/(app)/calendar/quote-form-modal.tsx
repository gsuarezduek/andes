"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextField, TextareaField } from "@/components/ui/fields";
import { ConversationPicker } from "@/components/whatsapp/conversation-picker";
import type { ConversationPickerOption } from "@/lib/rental-quotes";
import type { CalendarColumn, CalendarRow } from "@/lib/calendar";
import { buildQuoteRange, estimateQuoteTotal, quoteDaysBreakdown, quotePricePerDay } from "@/lib/quote-estimate";
import { formatArs, formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import {
  adjustmentsIn,
  defaultQuoteCurrency,
  estimateQuoteTotalUsd,
  extrasIn,
  quotePricingCalendar,
  usdDaysSummary,
  webAmountIn,
  type QuoteUsdPricing,
} from "@/lib/usd-pricing/quote";
import { QuoteCurrencyField } from "./quote-currency-field";
import { createQuote } from "./actions";
import { sendQuoteWhatsApp, type SendQuoteWhatsAppResult } from "./quote-whatsapp-actions";
import type { PaymentPriceAdjustment } from "@/lib/quote-price-options";
import type { LongRentalTier } from "@/lib/long-rental-discount";
import { QuotePriceBox, QuoteRentWithTotal } from "./quote-per-day-box";
import { matchPlaceId, placesForCar, type LocationCatalog } from "@/lib/location-fees";
import { QuotePlaceFields, useQuotePlaces } from "./quote-place-fields";
import { extrasForVehicle, type WebExtra } from "@/lib/rental-price";
import { quoteDayRent } from "@/lib/quote-extras";
import { ExtrasChecklist, extrasTotalFor, type ExtraQty } from "@/components/rentals/price-parts";
import { ButtonLink } from "@/components/ui/button";
import { newRentalHref } from "@/lib/new-rental-link";
import { DiscountField, EMPTY_DISCOUNT, type DiscountState } from "@/components/rentals/discount-field";
import { discountInputFromRaw } from "@/lib/agreed-discount";
import { quotePriceOptions } from "@/lib/quote-price-options";
import { parseAmount as parseMoney } from "@/lib/competitor-prices/quote-input";

/** Horario por defecto al abrir el presupuestador: retiro y devolución a la
 *  misma hora al día siguiente ya facturan 1 día, no 2 — el caso más común.
 *  Editable; se puede borrar para volver al criterio de "días de calendario". */
const DEFAULT_TIME = "09:00";
/** Devolución por defecto de un presupuesto de 1 solo día (mismo día de
 *  calendario elegido dos veces): vuelve ese mismo día a la tarde — si fuera
 *  a la mañana siguiente pisaría el día de al lado, que en el caso típico
 *  (día suelto entre dos reservas) está ocupado. Editable. */
const SINGLE_DAY_RETURN_TIME = "20:00";

/** "2026-07-18" → "18/07". */
function fmtShortDate(s: string): string {
  const [, m, d] = s.split("-");
  return `${d}/${m}`;
}

/** "5 días", "1 día + 2 horas extra". */
function billedDaysLabel(b: { days: number; extraHours: number }): string {
  const days = `${b.days} día${b.days === 1 ? "" : "s"}`;
  if (b.extraHours <= 0) return days;
  return `${days} + ${b.extraHours} hora${b.extraHours === 1 ? "" : "s"} extra`;
}

/** Datos con los que se abre el presupuesto cuando viene de un chat de WhatsApp. */
export type InitialQuote = {
  vehicleId: string;
  startKey: string;
  endKey: string;
  pickupTime: string | null;
  returnTime: string | null;
  /** Como lo dijo el cliente: se busca entre los lugares de ese auto (la web separa auto y camioneta). */
  pickupPlace: string | null;
  returnPlace: string | null;
  clientName: string | null;
  note: string | null;
  conversation: ConversationPickerOption;
};

/** Alta de un presupuesto — se abre al completar la selección de días (dos
 *  toques) en una fila del Calendario. Todo el resumen/sugerido se calcula
 *  100% en el cliente, a partir de los datos que ya trajo `getCalendarData`
 *  (sin queries nuevas). */
export function QuoteFormModal({
  vehicleId,
  startIndex,
  endIndex,
  row,
  columns,
  conversationOptions,
  extraHourPercent,
  priceAdjustments,
  longRentalTiers,
  locationCatalog,
  webExtras,
  usdPricing,
  initial,
  onBlockInstead,
  onClose,
}: {
  vehicleId: string;
  startIndex: number;
  endIndex: number;
  row: CalendarRow;
  columns: CalendarColumn[];
  conversationOptions: ConversationPickerOption[];
  extraHourPercent: number | null;
  /** Descuentos/recargos por medio de pago de VikRentCar (ver `quotePriceOptions`). */
  priceAdjustments: PaymentPriceAdjustment[];
  /** Descuento por alquiler largo (Configuración → Condiciones, ver `quotePriceOptions`). */
  longRentalTiers: LongRentalTier[];
  /** Lugares y costos de traslado de VikRentCar (ver `quoteDeliveryFee`). */
  locationCatalog: LocationCatalog;
  /** Opcionales de la web (v230), el mismo checklist que el alta de una reserva. */
  webExtras: WebExtra[];
  /** Precios en USD y dólar de precios, para presupuestar en dólares (v275). */
  usdPricing: QuoteUsdPricing;
  initial?: InitialQuote | null;
  /** "Bloquear auto" (v198): cambia a un bloqueo con los mismos días. */
  onBlockInstead?: () => void;
  onClose: () => void;
}) {
  const days = endIndex - startIndex + 1;
  const singleDay = days === 1;
  const startKey = columns[startIndex]!.key;
  const endKey = columns[endIndex]!.key;
  const rangeDays = columns.slice(startIndex, endIndex + 1);
  // Temporadas de ESTE auto puntual (row.seasonsByDay, filtrado por
  // wpCarId) — no `CalendarColumn.seasons`, que es fleet-wide y solo
  // alimenta el marcador visual del encabezado.
  const daySeasons = row.seasonsByDay.slice(startIndex, endIndex + 1);

  // Horarios de retiro/devolución: siempre visibles, precargados a la misma
  // hora (retiro hoy 9am + devolución mañana 9am ya factura 1 día, no 2) —
  // editable, y se puede vaciar para volver al criterio de "días de
  // calendario" (ver `buildQuoteRange`).
  const [pickupTime, setPickupTime] = useState(initial?.pickupTime ?? DEFAULT_TIME);
  const [returnTime, setReturnTime] = useState(
    // Sin hora de devolución dicha, vuelve a la misma hora que retira: no suma horas extra.
    initial?.returnTime ?? (singleDay ? SINGLE_DAY_RETURN_TIME : (initial?.pickupTime ?? DEFAULT_TIME)),
  );
  const { startAt, endAt } = buildQuoteRange(startKey, endKey, pickupTime || null, returnTime || null);
  const timesInvalid = endAt.getTime() <= startAt.getTime();
  const breakdown = timesInvalid ? { days, extraHours: 0 } : quoteDaysBreakdown(startAt, endAt, extraHourPercent);

  // Moneda (v275): en dólares, el alquiler sale de los precios en USD de
  // Tarifas, y el traslado y los extras de la web (en pesos) se pasan con el
  // dólar de precios. Arranca en dólares si el retiro es lejano.
  const usdCalendar = quotePricingCalendar(usdPricing);
  const usdPrices = row.wpCarId != null ? usdPricing.pricesByCar[row.wpCarId] : undefined;
  const suggestedUsd = estimateQuoteTotalUsd(usdPrices, startKey, breakdown, extraHourPercent, usdCalendar);
  const [currency, setCurrency] = useState<Currency>(() =>
    defaultQuoteCurrency(startKey, usdPricing, suggestedUsd != null),
  );
  const fxRate = usdPricing.rate;

  const places = useQuotePlaces(
    locationCatalog,
    row.wpCarId,
    breakdown.days,
    initial
      ? {
          pickupPlaceId: matchPlaceId(placesForCar(locationCatalog, row.wpCarId, "pickup"), initial.pickupPlace),
          returnPlaceId: matchPlaceId(placesForCar(locationCatalog, row.wpCarId, "return"), initial.returnPlace),
          deliveryFee: null,
        }
      : undefined,
    { currency, fromArs: (ars) => webAmountIn(ars, currency, fxRate) },
  );
  // Extras de la web (v230): opcionales, se suman como el traslado.
  const extras = extrasIn(extrasForVehicle(webExtras, row.isTruck), currency, fxRate);
  const adjustments = adjustmentsIn(priceAdjustments, currency, fxRate);
  const [extraQty, setExtraQty] = useState<ExtraQty>({});
  const suggested =
    currency === "usd"
      ? suggestedUsd
      : estimateQuoteTotal(row.dailyRate, row.todaySeasons, daySeasons, breakdown, extraHourPercent);
  const seasonDaysInRange = rangeDays
    .map((c, i) => ({ key: c.key, seasons: daySeasons[i]! }))
    .filter((d) => d.seasons.length > 0);

  const conflicts = [
    ...row.bars
      .filter((b) => b.startIndex <= endIndex && b.startIndex + b.span - 1 >= startIndex)
      .map((b) => b.clientName),
    ...row.quotes
      .filter((q) => q.startIndex <= endIndex && q.startIndex + q.span - 1 >= startIndex)
      .map((q) => `Presupuesto: ${q.clientName ?? "sin nombre"}`),
    ...row.blocks
      .filter((b) => b.startIndex <= endIndex && b.startIndex + b.span - 1 >= startIndex)
      .map((b) => `Bloqueo: ${b.reason}`),
  ];

  // El total sigue al sugerido mientras el usuario no lo haya editado a
  // mano — derivado directo, sin estado espejo: fix del bug donde quedaba
  // pegado al sugerido inicial y, al cambiar los horarios, el "precio por
  // día" se recalculaba sobre ese total viejo (subía en vez de quedar igual).
  const [totalOverride, setTotalOverride] = useState<string | null>(null);
  const total = totalOverride ?? (suggested != null ? String(suggested.total) : "");
  const totalNumber = Number(total.replace(",", "."));
  const perDay = quotePricePerDay(totalNumber, breakdown.days);
  // El permiso de cruce a Chile vale un día del alquiler, con el descuento por alquiler largo.
  const dayRent = quoteDayRent(totalNumber, breakdown.days, longRentalTiers);
  const extrasTotal = extrasTotalFor(extras, extraQty, breakdown.days, dayRent);
  const hasPriceAdjustments = priceAdjustments.length > 0 || longRentalTiers.length > 0;
  // Descuento acordado (v249): % o $ sobre alquiler + traslado + extras.
  const [discountState, setDiscountState] = useState<DiscountState>(EMPTY_DISCOUNT);
  const parsedDiscount = discountInputFromRaw(discountState.mode, discountState.raw, null, parseMoney);
  const discount = parsedDiscount === "invalid" ? null : parsedDiscount;
  const discountPreview =
    Number.isFinite(totalNumber) && totalNumber > 0
      ? (quotePriceOptions(totalNumber, breakdown.days, [], places.fee + extrasTotal, longRentalTiers, discount, currency)[0]
          ?.manualDiscount ?? 0)
      : 0;
  const [conversation, setConversation] = useState<ConversationPickerOption | null>(initial?.conversation ?? null);
  const [pending, start] = useTransition();
  const [retrying, startRetry] = useTransition();
  const [error, setError] = useState<string>();
  // Presupuesto ya guardado pero cuyo envío por WhatsApp no salió: el modal
  // queda abierto mostrando el motivo (en vez de cerrarse como si nada) y el
  // formulario se bloquea para no guardarlo dos veces.
  const [savedUnsent, setSavedUnsent] = useState<{ id: string; result: SendQuoteWhatsAppResult } | null>(null);
  // "Guardar y enviar" no es un submit propio a propósito: Enter en un campo
  // de texto dispara el primer botón submit del form, y no queremos mandarle
  // un WhatsApp al cliente por apretar Enter. Este botón marca la intención y
  // pide el submit a mano.
  const sendIntent = useRef(false);
  const router = useRouter();

  // Cambiar la moneda vuelve al sugerido y al traslado calculado en la moneda
  // nueva; un descuento en monto fijo se borra (estaba en la otra moneda).
  function changeCurrency(next: Currency) {
    if (next === currency) return;
    setCurrency(next);
    setTotalOverride(null);
    places.resetFee();
    if (discountState.mode === "amount") setDiscountState(EMPTY_DISCOUNT);
  }

  function closeAndRefresh() {
    onClose();
    router.refresh();
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (savedUnsent) return;
    if (parsedDiscount === "invalid") {
      setError("Revisá el descuento.");
      return;
    }
    setError(undefined);
    const send = sendIntent.current && conversation != null;
    sendIntent.current = false;
    const data = new FormData(e.currentTarget);
    data.set("vehicleId", vehicleId);
    data.set("startDate", startKey);
    data.set("endDate", endKey);
    if (conversation) data.set("conversationId", conversation.id);
    start(async () => {
      try {
        const res = await createQuote(data, send);
        if ("error" in res) {
          setError(res.error);
          return;
        }
        const { id, whatsapp } = res;
        if (whatsapp && !whatsapp.sent) {
          setSavedUnsent({ id, result: whatsapp });
          return;
        }
        closeAndRefresh();
      } catch {
        setError("No se pudo guardar el presupuesto.");
      }
    });
  }

  function retrySend() {
    if (!savedUnsent) return;
    const { id } = savedUnsent;
    startRetry(async () => {
      const result = await sendQuoteWhatsApp(id);
      if (result.sent) closeAndRefresh();
      else setSavedUnsent({ id, result });
    });
  }

  return (
    <Modal open onClose={onClose} title="Nuevo presupuesto" className="max-w-md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <fieldset disabled={savedUnsent != null} className="contents">
        <div className="rounded-lg border border-foreground/10 bg-foreground/[0.03] p-3 text-sm">
          <p className="font-semibold">{row.name ?? row.plate ?? row.label}</p>
          <p className="text-foreground/60">
            {singleDay ? fmtShortDate(startKey) : `${fmtShortDate(startKey)} al ${fmtShortDate(endKey)}`}
            {/* Siempre los días que se facturan con los horarios elegidos, no
                las columnas del calendario (9am a 9am del 23 al 28 = 5, no 6). */}
            {timesInvalid ? null : ` · ${billedDaysLabel(breakdown)}`}
          </p>
          {onBlockInstead && !initial ? (
            <button
              type="button"
              onClick={onBlockInstead}
              className="mt-2 block text-xs font-semibold text-slate-700 underline underline-offset-2 dark:text-slate-300"
            >
              🔒 No es un presupuesto: bloquear el auto en estos días
            </button>
          ) : null}
          {!timesInvalid ? (
            <ButtonLink
              href={newRentalHref({
                vehicleId,
                start: `${startKey}T${pickupTime || DEFAULT_TIME}`,
                end: `${endKey}T${returnTime || pickupTime || DEFAULT_TIME}`,
                conversationId: conversation?.id ?? null,
              })}
              variant="secondary"
              className="mt-2 w-full"
            >
              📝 Crear la reserva con estos días
            </ButtonLink>
          ) : null}
        </div>

        <div className="rounded-lg border border-foreground/10 p-3 text-sm">
          <p className="mb-2 font-medium text-foreground/70">Horarios de retiro/devolución</p>
          <div className="grid grid-cols-2 gap-3">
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
            <p className="mt-2 text-xs font-medium text-red-600">
              La devolución tiene que ser posterior al retiro.
            </p>
          ) : (
            <p className="mt-2 text-xs text-foreground/60">
              Se factura <span className="font-semibold">{billedDaysLabel(breakdown)}</span>.
            </p>
          )}
        </div>

        <QuoteCurrencyField
          currency={currency}
          onChange={changeCurrency}
          pricing={usdPricing}
          startKey={startKey}
        />

        <QuotePlaceFields places={places} />

        <ExtrasChecklist
          extras={extras}
          qty={extraQty}
          onChange={setExtraQty}
          days={breakdown.days}
          dayRent={dayRent}
          label="Extras (opcional)"
          currency={currency}
        />

        {/* Ya guardado: el calendario se refresca con este mismo presupuesto
            adentro y el aviso lo contaría como una superposición consigo mismo. */}
        {conflicts.length > 0 && !savedUnsent ? (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-amber-700 dark:text-amber-400">
            Ojo: se superpone con {conflicts.join(", ")}. Es solo un borrador — se puede guardar igual.
          </p>
        ) : null}

        {currency === "ars" && seasonDaysInRange.length > 0 ? (
          <p className="rounded-lg border border-purple-500/30 bg-purple-500/5 p-2.5 text-xs text-purple-700 dark:text-purple-400">
            Incluye temporada con aumento (
            {seasonDaysInRange.map((c) => `${fmtShortDate(c.key)} +${c.seasons[0]!.diffPercent}%`).join(", ")}) —
            el sugerido ya lo tiene en cuenta.
          </p>
        ) : null}

        <QuoteRentWithTotal
          field={
            <TextField
              id="estimatedTotal"
              label={`${places.fee > 0 || extrasTotal > 0 || discount ? "Alquiler del auto" : "Total estimado"}${hasPriceAdjustments ? " (precio de lista)" : ""}`}
              type="text"
              inputMode="decimal"
              prefix={currency === "usd" ? "US$" : "$"}
              value={total}
              onChange={(e) => setTotalOverride(e.target.value)}
            />
          }
          hint={
            currency === "usd"
              ? suggested != null
                ? `Sugerido: ${formatMoney(suggested.total, "usd")} (${
                    usdDaysSummary(usdPrices, startKey, breakdown.days, usdCalendar) ?? "precios en USD"
                  }${suggested.extraAmount > 0 ? " + horas extra" : ""})`
                : "Sin precio en USD para este auto en estas fechas (Vehículos → Tarifas → Precios en USD)"
              : suggested != null
                ? `Sugerido: ${formatArs(suggested.total)} (tarifa × días${seasonDaysInRange.length > 0 ? ", con temporada" : ""})`
                : "Sin tarifa cargada para este auto"
          }
          rent={totalNumber}
          days={breakdown.days}
          deliveryFee={places.fee}
          extrasTotal={extrasTotal}
          longRentalTiers={longRentalTiers}
          discount={discount}
          currency={currency}
        />
        <DiscountField
          value={discountState}
          onChange={setDiscountState}
          amount={discountPreview}
          currency={currency}
          error={parsedDiscount === "invalid" ? "Un número (el % entre 0 y 100)." : undefined}
          hint="Opcional. Sobre todo lo que paga (alquiler, traslado y extras)."
        />
        {perDay != null ? (
          <QuotePriceBox
            total={totalNumber}
            days={breakdown.days}
            adjustments={adjustments}
            longRentalTiers={longRentalTiers}
            extra={suggested && suggested.extraAmount > 0 ? { hours: breakdown.extraHours, amount: suggested.extraAmount } : null}
            deliveryFee={places.fee}
            extrasTotal={extrasTotal}
            discount={discount}
            currency={currency}
          />
        ) : null}
        <TextField id="clientName" label="Cliente" hint="Opcional" type="text" defaultValue={initial?.clientName ?? undefined} />
        <TextareaField id="note" label="Nota" hint="Opcional" defaultValue={initial?.note ?? undefined} />

        <div>
          <p className="mb-1.5 text-sm font-medium text-foreground/80">Conversación de WhatsApp</p>
          <ConversationPicker options={conversationOptions} selected={conversation} onPick={setConversation} />
          {!conversation ? (
            <p className="mt-1.5 text-xs text-foreground/50">
              Vinculá la conversación del cliente para poder enviarle el presupuesto al guardar.
            </p>
          ) : null}
        </div>
        </fieldset>

        {error && <p className="text-sm text-red-600">{error}</p>}

        {savedUnsent ? (
          // En el celular el resultado queda abajo del formulario: se baja
          // solo hasta acá para que no pase desapercibido.
          <div ref={(el) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" })} className="flex flex-col gap-2">
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2 text-sm text-emerald-700 dark:text-emerald-400">
              Presupuesto guardado.
            </p>
            <p
              className={
                savedUnsent.result.kind === "failed"
                  ? "text-sm text-red-600"
                  : "rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-sm text-amber-700 dark:text-amber-400"
              }
            >
              {savedUnsent.result.error ?? "No se pudo enviar por WhatsApp."}
            </p>
            <div className="flex gap-2">
              {savedUnsent.result.kind === "failed" ? (
                <Button type="button" variant="secondary" className="flex-1" onClick={retrySend} disabled={pending || retrying}>
                  {retrying ? "Enviando…" : "Reintentar envío"}
                </Button>
              ) : null}
              <Button type="button" className="flex-1" onClick={closeAndRefresh} disabled={retrying}>
                Cerrar
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {conversation ? (
              <Button
                type="button"
                disabled={pending || timesInvalid}
                onClick={(e) => {
                  sendIntent.current = true;
                  e.currentTarget.form?.requestSubmit();
                }}
              >
                {pending ? "Guardando…" : "Guardar y enviar por WhatsApp"}
              </Button>
            ) : null}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={pending}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={conversation ? "secondary" : undefined}
                className="flex-1"
                disabled={pending || timesInvalid}
              >
                {pending ? "Guardando…" : conversation ? "Guardar sin enviar" : "Guardar presupuesto"}
              </Button>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
