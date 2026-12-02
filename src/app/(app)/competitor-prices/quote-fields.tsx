"use client";

import { useState } from "react";
import type { Currency } from "@prisma/client";
import { formatMoney } from "@/lib/contract";
import { dailyFromTotal, rentalDays } from "@/lib/competitor-prices/manual";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { isDateKey } from "@/lib/rooms/dates";
import { DateField, SelectField, TextField } from "@/components/ui/fields";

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
      <TextField id="quoteUrl" label="Link de la cotización (opcional)" type="url" placeholder="https://…" />
      {withNote ? (
        <TextField id="note" label="Nota (opcional)" placeholder="Ej. con seguro incluido, franquicia $500.000" />
      ) : null}
    </div>
  );
}
