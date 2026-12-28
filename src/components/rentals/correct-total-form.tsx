"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { TextField, TextareaField } from "@/components/ui/fields";
import { formatMoney, roundMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { correctRentalTotal } from "@/app/(app)/rentals/actions/correct-total";

export type CorrectTotalFormProps = {
  rentalId: string;
  /** Total del contrato hoy. */
  total: number;
  /** Seña + pagado. */
  paid: number;
  currency: Currency;
  hasWriteOff: boolean;
  hasDiscount: boolean;
  onDone: () => void;
};

/** Corregir el total mal cargado de una reserva finalizada (v295, solo admin). */
export function CorrectTotalForm({ rentalId, total, paid, currency, hasWriteOff, hasDiscount, onDone }: CorrectTotalFormProps) {
  const [totalInput, setTotalInput] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const router = useRouter();

  if (hasWriteOff) {
    return (
      <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
        La reserva tiene un saldo condonado. Deshacé la condonación antes de corregir el total.
      </p>
    );
  }

  const money = (n: number) => formatMoney(n, currency);
  const next = totalInput.trim() ? parseAmount(totalInput) : null;
  const invalid = totalInput.trim() !== "" && (next == null || next <= 0);
  const valid = next != null && next > 0 && Math.abs(next - total) >= 0.01;
  const balance = roundMoney((valid ? next : total) - paid);

  function submit() {
    setError(undefined);
    start(async () => {
      const res = await correctRentalTotal(rentalId, { total: totalInput, expectedTotal: total, reason });
      if (res.error) {
        setError(res.error);
        return;
      }
      onDone();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="divide-y divide-foreground/10 rounded-lg bg-foreground/5 px-3 text-sm">
        <Row label="Total" value={valid ? `${money(total)} → ${money(next)}` : money(total)} />
        <Row label="Pagado" value={money(paid)} />
        <Row label={balance < 0 ? "A favor del cliente" : "Saldo"} value={money(Math.abs(balance))} strong />
      </div>
      <div className="flex flex-col gap-2">
        <TextField
          id="correct_total"
          label="Total correcto"
          type="text"
          inputMode="decimal"
          prefix={currency === "usd" ? "US$" : "$"}
          value={totalInput}
          onChange={(e) => setTotalInput(e.target.value)}
          error={invalid ? "Un número mayor a cero." : undefined}
        />
        {paid > 0 && Math.abs(paid - total) >= 0.01 && (
          <button
            type="button"
            onClick={() => setTotalInput(String(paid).replace(".", ","))}
            className="min-h-9 self-start text-sm font-medium underline"
          >
            Usar lo pagado ({money(paid)})
          </button>
        )}
      </div>
      <TextareaField
        id="correct_total_reason"
        label="Motivo"
        hint="Obligatorio. Ej: el precio acordado era otro."
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
      />
      <p className="flex items-center gap-1.5 text-xs text-foreground/60">
        El acta firmada y la Caja no cambian.
        <HelpTip>
          <span>Cambian el total, el saldo y Reportes. Queda en «Cambios de precio» con tu nombre y el motivo.</span>
          <span>El acta sigue mostrando el total que firmó el cliente.</span>
          <span>Si el total está bien pero no se va a cobrar, usá «Aceptar pérdida».</span>
        </HelpTip>
      </p>
      {hasDiscount && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          El descuento acordado se quita: el total nuevo es el final.
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="button" disabled={pending || !valid || reason.trim().length < 3} onClick={submit}>
        {pending ? "Guardando…" : "Corregir total"}
      </Button>
    </div>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <span className="text-foreground/60">{label}</span>
      <span className={`text-right tabular-nums ${strong ? "font-semibold" : ""}`}>{value}</span>
    </div>
  );
}
