"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import type { Currency } from "@prisma/client";
import { formatMoney } from "@/lib/contract";
import { dailyFromTotal, rentalDays } from "@/lib/competitor-prices/manual";
import { DEFAULT_QUOTE_LOCATION, parseAmount } from "@/lib/competitor-prices/quote-input";
import { isDateKey } from "@/lib/rooms/dates";
import { DateField, FormError, SelectField, TextField } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { updateCompetitorQuoteDetails, type CompetitorFormState } from "./actions";

/** "3 días · $ 82.111/día" a partir de lo tipeado, o null si todavía falta algo. */
export function quotePreview(pickup: string, ret: string, total: string, currency: Currency): string | null {
  if (!isDateKey(pickup) || !isDateKey(ret)) return null;
  const days = rentalDays(pickup, ret);
  if (days == null) return "La devolución es antes del retiro.";
  const amount = parseAmount(total);
  const daysText = `${days} ${days === 1 ? "día" : "días"}`;
  if (amount == null || amount <= 0) return daysText;
  return `${daysText} · ${formatMoney(dailyFromTotal(amount, days), currency)}/día`;
}

/**
 * Campos de una cotización para un `<form action>` (modal del auto): retiro y
 * devolución (DateField, tipeables en el celular), total, moneda, link y nota.
 * Manda `pickupDate`/`returnDate` en ISO por inputs ocultos y muestra en vivo
 * los días y el precio por día.
 */
export function QuoteFields({
  idPrefix,
  defaultCurrency = "ars",
  withNote = false,
}: {
  idPrefix: string;
  defaultCurrency?: Currency;
  withNote?: boolean;
}) {
  const [pickup, setPickup] = useState("");
  const [ret, setRet] = useState("");
  const [total, setTotal] = useState("");
  const [currency, setCurrency] = useState<Currency>(defaultCurrency);
  const preview = quotePreview(pickup, ret, total, currency);

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name="pickupDate" value={pickup} />
      <input type="hidden" name="returnDate" value={ret} />
      <div className="grid grid-cols-2 gap-2">
        <DateField id={`${idPrefix}-pickup`} label="Retiro" value={pickup} onChange={setPickup} />
        <DateField id={`${idPrefix}-return`} label="Devolución" value={ret} onChange={setRet} />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <TextField
          id="total"
          label="Precio total"
          inputMode="decimal"
          placeholder="Ej. 246.333"
          value={total}
          onChange={(e) => setTotal(e.target.value)}
          required
        />
        <SelectField
          id="currency"
          label="Moneda"
          value={currency}
          onChange={(e) => setCurrency(e.target.value === "usd" ? "usd" : "ars")}
        >
          <option value="ars">$ pesos</option>
          <option value="usd">US$ dólares</option>
        </SelectField>
      </div>
      {preview ? <p className="text-sm text-foreground/70">{preview}</p> : null}
      <AvailabilitySelect id={`${idPrefix}-availability`} defaultValue="available" />
      <TextField id="quotedModel" label="Modelo cotizado (si era otro)" placeholder="Ej. Corolla Cross" autoComplete="off" />
      <TextField id="location" label="Lugar" defaultValue={DEFAULT_QUOTE_LOCATION} />
      <TextField id="quoteUrl" label="Link de la cotización (opcional)" type="url" placeholder="https://…" />
      {withNote ? (
        <TextField id="note" label="Nota (opcional)" placeholder="Ej. prepago, seguro incluido, franquicia $500.000" />
      ) : null}
    </div>
  );
}

function AvailabilitySelect({ id, defaultValue }: { id: string; defaultValue: "available" | "limited" }) {
  return (
    <SelectField
      id={id}
      name="availability"
      label="Disponibilidad"
      defaultValue={defaultValue}
      hint='Si no tenían ningún auto, cargalo como "Sin disponibilidad" desde Cargar precios.'
    >
      <option value="available">Disponible</option>
      <option value="limited">Disponibilidad limitada</option>
    </SelectField>
  );
}

export type QuoteDetails = {
  note: string | null;
  location: string | null;
  quoteUrl: string | null;
  /** Solo en un precio (un "Sin disponibilidad" no tiene modelo ni disponibilidad que corregir). */
  quotedModel?: string | null;
  availability?: "available" | "limited";
};

/**
 * v135: corrige nota, lugar, link (y en un precio, modelo cotizado y
 * disponibilidad) de una cotización ya cargada, sin sumar una fila al
 * historial. La `key` con los valores remonta el form con lo guardado.
 */
export function QuoteDetailsForm({
  kind,
  id,
  initial,
}: {
  kind: "price" | "stockout";
  id: string;
  initial: QuoteDetails;
}) {
  const [state, action, pending] = useActionState<CompetitorFormState, FormData>(
    updateCompetitorQuoteDetails.bind(null, kind, id),
    {},
  );
  const p = `edit-${id}`;
  // Envío a mano: `<form action>` vaciaría lo tipeado si hay un error (ej. link inválido).
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  }
  return (
    <form
      key={[initial.note, initial.location, initial.quoteUrl, initial.quotedModel, initial.availability].join("|")}
      onSubmit={submit}
      className="flex flex-col gap-3"
    >
      {kind === "price" ? (
        <>
          <AvailabilitySelect id={`${p}-availability`} defaultValue={initial.availability ?? "available"} />
          <TextField
            id={`${p}-model`}
            name="quotedModel"
            label="Modelo cotizado (si era otro)"
            defaultValue={initial.quotedModel ?? ""}
            autoComplete="off"
          />
        </>
      ) : null}
      <TextField id={`${p}-location`} name="location" label="Lugar" defaultValue={initial.location ?? ""} />
      <TextField
        id={`${p}-url`}
        name="quoteUrl"
        label="Link de la cotización"
        type="url"
        placeholder="https://…"
        defaultValue={initial.quoteUrl ?? ""}
      />
      <TextField id={`${p}-note`} name="note" label="Nota" defaultValue={initial.note ?? ""} />
      <FormError>{state.error}</FormError>
      {state.ok ? <p className="text-sm text-emerald-700 dark:text-emerald-400">Guardado.</p> : null}
      <Button type="submit" variant="secondary" className="self-start" disabled={pending}>
        {pending ? "Guardando…" : "Guardar cambios"}
      </Button>
    </form>
  );
}
