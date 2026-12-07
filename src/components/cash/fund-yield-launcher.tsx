"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextField, TextareaField, FormError } from "@/components/ui/fields";
import { CurrencyToggle } from "@/components/cash/currency-toggle";
import { recordFundYield } from "@/app/(app)/caja/fund-actions";
import { formatMoney } from "@/lib/contract";
import { fundYield } from "@/lib/investment-funds";
import { parseDecimal } from "@/lib/number-input";
import type { Currency, CurrencyTotals } from "@/lib/currency";

/**
 * «Cargar saldo real» del fondo (v159): se escribe lo que informa el banco o
 * el broker y la diferencia con lo registrado queda como rendimiento (o
 * pérdida). A diferencia de depositar/retirar, el rendimiento sí suma al
 * saldo de la cuenta y al Neto de Reportes (ver `recordFundYield`).
 */
export function FundYieldLauncher({
  paymentMethodId,
  balance,
  onDone,
}: {
  paymentMethodId: string;
  /** Saldo registrado del fondo. */
  balance: CurrencyTotals;
  onDone?: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [currency, setCurrency] = useState<Currency>("ars");
  const [real, setReal] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const recorded = balance[currency];
  const parsed = parseDecimal(real);
  const amount = parsed != null && parsed >= 0 ? fundYield(recorded, parsed) : null;

  function openModal() {
    // Arranca en la moneda que tenga fondos (pesos si hay de las dos).
    setCurrency(balance.ars === 0 && balance.usd !== 0 ? "usd" : "ars");
    setReal("");
    setNote("");
    setError(undefined);
    setOpen(true);
  }

  function changeCurrency(c: Currency) {
    setCurrency(c);
    setReal("");
    setError(undefined);
  }

  function submit() {
    if (parsed == null || parsed < 0) {
      setError("Revisá el saldo: sin puntos de miles y los centavos con coma.");
      return;
    }
    if (amount === 0) {
      setError("Es igual al saldo registrado: no hay rendimiento para cargar.");
      return;
    }
    startTransition(async () => {
      const res = await recordFundYield({ paymentMethodId, currency, realBalance: parsed, seen: recorded, note });
      if (res.error) {
        setError(res.error);
        return;
      }
      setOpen(false);
      onDone?.(
        amount != null && amount < 0
          ? `Listo: pérdida de ${formatMoney(-amount, currency)} registrada.`
          : `Listo: rendimiento de ${formatMoney(amount ?? 0, currency)} registrado.`,
      );
    });
  }

  return (
    <>
      <Button type="button" onClick={openModal}>
        Cargar saldo real
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Saldo real del fondo" className="max-w-md">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-foreground/70">
            Andes tiene registrado <strong>{formatMoney(recorded, currency)}</strong> en el fondo. Cargá el saldo que
            muestra el banco o el broker hoy: la diferencia es el rendimiento.
          </p>
          <div className="grid grid-cols-[7fr_3fr] gap-2">
            <TextField
              id="fund-real-balance"
              label="Saldo real del fondo"
              type="text"
              inputMode="decimal"
              prefix={currency === "usd" ? "US$" : "$"}
              hint="Sin puntos de miles; los centavos con coma."
              value={real}
              onChange={(e) => setReal(e.target.value)}
              autoFocus
            />
            <CurrencyToggle value={currency} onChange={changeCurrency} name="currency" />
          </div>
          {amount != null && amount !== 0 && (
            <p
              className={`text-base font-bold ${amount > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
            >
              {amount > 0
                ? `Rendimiento: +${formatMoney(amount, currency)}`
                : `Pérdida del fondo: −${formatMoney(-amount, currency)}`}
            </p>
          )}
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            Si en el medio depositaste o retiraste del fondo, cargalo primero con «+ Depositar a fondos» o «+ Retirar de fondos»: si no,
            se cuenta como rendimiento.
          </p>
          <TextareaField
            id="fund-yield-note"
            label="Nota (opcional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
          />
          {amount != null && amount !== 0 && (
            <p className="text-xs text-foreground/60">
              El fondo y el saldo de la cuenta pasan a sumar {amount > 0 ? "+" : "−"}
              {formatMoney(Math.abs(amount), currency)}, y {amount > 0 ? "suma" : "resta"} en el Neto de Reportes. Se
              puede eliminar después.
            </p>
          )}
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={submit} disabled={pending}>
              {pending ? "Guardando…" : amount != null && amount < 0 ? "Registrar pérdida" : "Registrar rendimiento"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
