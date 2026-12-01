"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextField, TextareaField, FormError } from "@/components/ui/fields";
import { submitCashCount } from "@/app/(app)/cash-count-actions";
import { formatMoney } from "@/lib/contract";
import { cashCountDiff, describeCashCountDiff, roundCents } from "@/lib/cash-count";
import { parseDecimal } from "@/lib/number-input";

export type CashCountLast = {
  countedByName: string;
  when: string;
  /** Solo para admins: el resultado de un arqueo no lo ve el resto del equipo. `diffText` con signo ("−$ 12.000"). */
  result?: { matches: boolean; diffText: string };
};

function lastText(last: CashCountLast): string {
  const result = last.result ? (last.result.matches ? " · ✓ coincidía" : ` · ✗ ${last.result.diffText}`) : "";
  return `Último: ${last.countedByName} · ${last.when}${result}`;
}

/**
 * Arqueo de efectivo (Home, arriba a la derecha): muestra el saldo de
 * efectivo en pesos (el mismo de Caja → Saldos, ver `getCashCountBalanceArs`;
 * los dólares no se arquean, pedido del dueño) y deja marcar si coincide con
 * lo que hay. "No coincide" pide cuántos pesos se contaron y una nota.
 * Cualquier rol, cuando quiera (sin frecuencia fija).
 */
export function CashCountCard({ balance, last }: { balance: number; last: CashCountLast | null }) {
  const [open, setOpen] = useState(false);
  const [ars, setArs] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [cardError, setCardError] = useState<string>();
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  const parsed = parseDecimal(ars);
  const counted = parsed == null || parsed < 0 ? null : parsed;
  const diffText =
    counted != null ? describeCashCountDiff(cashCountDiff({ ars: balance, usd: 0 }, { ars: counted, usd: 0 })) : "";

  function confirmMatch() {
    setCardError(undefined);
    setDone(false);
    startTransition(async () => {
      const res = await submitCashCount({ seen: balance, counted: null });
      if (res.error) setCardError(res.error);
      else setDone(true);
    });
  }

  function openMismatch() {
    // Arranca con lo que dice Andes: se corrige al monto contado.
    setArs(String(balance));
    setNote("");
    setError(undefined);
    setCardError(undefined);
    setDone(false);
    setOpen(true);
  }

  function submitMismatch() {
    if (counted == null) {
      setError("Ingresá cuántos pesos contaste.");
      return;
    }
    if (roundCents(counted) === roundCents(balance)) {
      setError("El monto es igual al de Andes: cargá lo que contaste.");
      return;
    }
    startTransition(async () => {
      const res = await submitCashCount({ seen: balance, counted, note });
      if (res.error) {
        if (res.stale) {
          setOpen(false);
          setCardError(res.error);
        } else setError(res.error);
      } else {
        setOpen(false);
        setDone(true);
      }
    });
  }

  return (
    <section className="flex h-full w-full flex-col justify-between gap-2 rounded-xl border border-foreground/10 p-3">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Arqueo de efectivo</h2>
        <div className="text-right">
          <p className="text-lg font-bold leading-tight">{formatMoney(balance, "ars")}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="inline-flex h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg bg-emerald-600 px-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:pointer-events-none disabled:opacity-50"
          onClick={confirmMatch}
          disabled={pending}
        >
          ✓ Coincide
        </button>
        <button
          type="button"
          className="inline-flex h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-foreground/15 px-2 text-sm font-semibold transition-colors hover:bg-foreground/5 disabled:pointer-events-none disabled:opacity-50"
          onClick={openMismatch}
          disabled={pending}
        >
          ✗ No coincide
        </button>
      </div>
      {cardError && <FormError>{cardError}</FormError>}
      {done && !cardError && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">¡Gracias! Arqueo registrado.</p>}
      {last && !done && (
        // Un solo renglón: si no entra, se corta "quién · cuándo" con "…"
        // (texto completo en el tooltip), nunca el resultado.
        <p className="flex gap-1 whitespace-nowrap text-xs text-foreground/50" title={lastText(last)}>
          <span className="min-w-0 truncate">
            Último: {last.countedByName} · {last.when}
          </span>
          {last.result &&
            (last.result.matches ? (
              <span className="shrink-0 text-emerald-700 dark:text-emerald-400">· ✓ coincidía</span>
            ) : (
              <span className="shrink-0 font-medium text-red-700 dark:text-red-400">· ✗ {last.result.diffText}</span>
            ))}
        </p>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="El efectivo no coincide">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-foreground/70">
            Andes calcula {formatMoney(balance, "ars")} en efectivo. Cargá cuántos pesos contaste.
          </p>
          <TextField
            id="cash-count-ars"
            label="Pesos contados"
            type="text"
            inputMode="decimal"
            prefix="$"
            hint="Sin puntos de miles; los centavos con coma."
            value={ars}
            onChange={(e) => setArs(e.target.value)}
          />
          {diffText && <p className="text-sm font-semibold text-red-700 dark:text-red-400">{diffText}</p>}
          <TextareaField
            id="cash-count-note"
            label="¿Sabés qué pasó? (opcional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="danger" className="flex-1" onClick={submitMismatch} disabled={pending}>
              {pending ? "Enviando…" : "Avisar diferencia"}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
