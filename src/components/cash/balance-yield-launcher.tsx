"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { DateField, TextField, TextareaField, FormError } from "@/components/ui/fields";
import { CurrencyToggle } from "@/components/cash/currency-toggle";
import { recordBalanceYield } from "@/app/(app)/caja/fund-actions";
import { formatMoney } from "@/lib/contract";
import { formatDateInput } from "@/lib/datetime";
import { resolveMovementDate } from "@/lib/cash-movement-date";
import { parseDecimal } from "@/lib/number-input";
import type { Currency } from "@/lib/currency";

type Kind = "gain" | "loss";

/**
 * «Cargar rendimiento» de una cuenta que rinde sobre el saldo (v191, ver
 * `PaymentMethod.yieldsOnBalance`): monto directo, fecha y detalle. El signo
 * sale de Rendimiento/Pérdida (el teclado decimal del celular no tiene "−").
 */
export function BalanceYieldLauncher({
  paymentMethodId,
  onDone,
  buttonClassName = "",
}: {
  paymentMethodId: string;
  onDone?: (message: string) => void;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("gain");
  const [currency, setCurrency] = useState<Currency>("ars");
  const [raw, setRaw] = useState("");
  const [todayKey, setTodayKey] = useState(() => formatDateInput(new Date()));
  const [date, setDate] = useState(todayKey);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const parsed = parseDecimal(raw);
  const magnitude = parsed != null && parsed > 0 ? Math.round(parsed * 100) / 100 : null;
  const amount = magnitude ? (kind === "loss" ? -magnitude : magnitude) : null;
  // Misma regla que el servidor, para mostrar el motivo al lado del campo.
  const dateCheck = resolveMovementDate(date);

  function openModal() {
    const today = formatDateInput(new Date());
    setTodayKey(today);
    setDate(today);
    setKind("gain");
    setCurrency("ars");
    setRaw("");
    setNote("");
    setError(undefined);
    setOpen(true);
  }

  function submit() {
    if (!amount) {
      setError("Escribí el monto, mayor a cero: sin puntos de miles y los centavos con coma.");
      return;
    }
    if (!dateCheck.ok) {
      setError(dateCheck.error);
      return;
    }
    startTransition(async () => {
      const res = await recordBalanceYield({ paymentMethodId, amount, currency, dateKey: date, note });
      if (res.error) {
        setError(res.error);
        return;
      }
      setOpen(false);
      onDone?.(
        amount < 0
          ? `Listo: pérdida de ${formatMoney(-amount, currency)} registrada.`
          : `Listo: rendimiento de ${formatMoney(amount, currency)} registrado.`,
      );
    });
  }

  return (
    <>
      <Button type="button" onClick={openModal} className={buttonClassName}>
        Cargar rendimiento
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Cargar rendimiento" className="max-w-md">
        <div className="flex flex-col gap-4">
          <div className="flex h-11 rounded-lg border border-foreground/15 p-0.5" role="group" aria-label="Tipo">
            {(
              [
                ["gain", "Rendimiento"],
                ["loss", "Pérdida"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={`flex-1 rounded-md text-sm font-semibold transition-colors ${
                  kind === k
                    ? k === "gain"
                      ? "bg-emerald-600 text-white"
                      : "bg-red-600 text-white"
                    : "text-foreground/50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-[7fr_3fr] gap-2">
            <TextField
              id="balance-yield-amount"
              label="Monto"
              type="text"
              inputMode="decimal"
              prefix={currency === "usd" ? "US$" : "$"}
              hint="Sin puntos de miles; los centavos con coma."
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              autoFocus
            />
            <CurrencyToggle value={currency} onChange={setCurrency} name="currency" />
          </div>
          <DateField
            id="balance-yield-date"
            label="Fecha"
            hint={date && date !== todayKey ? "Se carga con esta fecha, no la de hoy" : "Si fue otro día, cambiala"}
            error={dateCheck.ok ? undefined : dateCheck.error}
            value={date}
            onChange={setDate}
          />
          <TextareaField
            id="balance-yield-note"
            label="Detalle (opcional)"
            placeholder="Ej: rendimiento diciembre"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
          />
          {amount != null && (
            <p
              className={`text-base font-bold ${amount > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
            >
              El saldo de la cuenta {amount > 0 ? "sube" : "baja"} {formatMoney(Math.abs(amount), currency)}
            </p>
          )}
          <p className="flex items-center gap-1.5 text-xs text-foreground/60">
            No es un ingreso.
            <HelpTip>No aparece en Movimientos ni genera comisión ni factura. {kind === "loss" ? "Resta" : "Suma"} en el Neto de Reportes como rendimiento. Se puede eliminar después.</HelpTip>
          </p>
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={submit} disabled={pending}>
              {pending ? "Guardando…" : kind === "loss" ? "Registrar pérdida" : "Registrar rendimiento"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
