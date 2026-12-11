"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextField, TextareaField, FormError } from "@/components/ui/fields";
import { submitAccountReconciliation } from "@/app/(app)/cash-count-actions";
import { formatMoney } from "@/lib/contract";
import {
  cashCountDiff,
  reconciliationNoun,
  roundCents,
  summarizeAdjustments,
  type CashCountStatus,
} from "@/lib/cash-count";
import { parseDecimal } from "@/lib/number-input";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import { useNow } from "@/components/ui/use-now";
import {
  CASH_COUNT_FRESHNESS,
  FRESHNESS_CARD_CLASS,
  FRESHNESS_TEXT_CLASS,
  RECONCILIATION_FRESHNESS,
  checkAgeText,
  checkFreshness,
} from "@/lib/check-freshness";

export type ReconcileLast = {
  byName: string;
  when: string;
  /** Cuándo se hizo (ISO), para el color de la tarjeta (v186). */
  at: string;
  status: CashCountStatus;
};

const STATUS_TEXT: Record<CashCountStatus, { text: string; className: string }> = {
  ok: {
    text: "✓ coincidía",
    className: "text-emerald-700 dark:text-emerald-400",
  },
  adjusted: {
    text: "ajustado",
    className: "text-amber-700 dark:text-amber-400",
  },
  reviewed: { text: "revisado", className: "text-foreground/60" },
  pending: {
    text: "✗ diferencia sin revisar",
    className: "font-medium text-red-700 dark:text-red-400",
  },
};

function totalsText(t: CurrencyTotals, withUsd: boolean): string {
  return withUsd ? `${formatMoney(t.ars, "ars")} · ${formatMoney(t.usd, "usd")}` : formatMoney(t.ars, "ars");
}

/**
 * Arqueo (efectivo) o conciliación (banco, billetera virtual) desde la página
 * de una cuenta propia — solo admins (v157). "Coincide" lo registra; "No
 * coincide" pide lo que hay realmente y ajusta el saldo a eso: la diferencia
 * queda como pérdida o sobrante (resta o suma en Reportes), así no se arrastra
 * al próximo control. Antes de ajustar se sugiere cargar el movimiento que
 * falte, si se sabe cuál es.
 *
 * Color según el último control (v186): verde (botones plegados detrás de
 * «Hacer otra conciliación»), naranja y rojo. Una conciliación es verde hasta
 * 3 días y roja desde 7; una cuenta de efectivo usa los tiempos del arqueo del
 * Home (6 h / 24 h). Se recalcula cada minuto, sin recargar.
 */
export function AccountReconcileCard({
  accountId,
  isCash,
  balance,
  last,
  serverNow,
}: {
  accountId: string;
  isCash: boolean;
  balance: CurrencyTotals;
  last: ReconcileLast | null;
  /** Hora del servidor (ms): el primer render usa esta, después corre sola. */
  serverNow: number;
}) {
  const noun = reconciliationNoun(isCash);
  const [open, setOpen] = useState(false);
  const [ars, setArs] = useState("");
  const [usd, setUsd] = useState("");
  const [withUsd, setWithUsd] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [cardError, setCardError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [pending, startTransition] = useTransition();
  // En verde los botones quedan plegados; «Hacer otro arqueo/otra conciliación» los abre.
  const [expanded, setExpanded] = useState(false);
  const now = useNow(serverNow);
  const lastAt = last ? new Date(last.at) : null;
  const freshness = checkFreshness(lastAt, now, isCash ? CASH_COUNT_FRESHNESS : RECONCILIATION_FRESHNESS);
  const showActions = freshness !== "fresh" || expanded;
  const age = lastAt ? checkAgeText(lastAt, now) : "";

  const hasUsd = balance.usd !== 0;
  const showUsd = hasUsd || withUsd;
  const parsedArs = parseDecimal(ars);
  const parsedUsd = showUsd ? parseDecimal(usd) : balance.usd;
  const counted =
    parsedArs != null && parsedArs >= 0 && parsedUsd != null && parsedUsd >= 0
      ? { ars: roundCents(parsedArs), usd: roundCents(parsedUsd) }
      : null;
  const diff = counted ? cashCountDiff({ ars: roundCents(balance.ars), usd: roundCents(balance.usd) }, counted) : null;
  const { losses, gains } = summarizeAdjustments(diff ? [diff] : []);
  const hasDiff = diff != null && (diff.ars !== 0 || diff.usd !== 0);

  function confirmMatch() {
    setCardError(undefined);
    setDone(undefined);
    startTransition(async () => {
      const res = await submitAccountReconciliation({
        accountId,
        seen: balance,
        counted: null,
      });
      if (res.error) setCardError(res.error);
      else {
        setDone(`Listo: ${noun} registrad${isCash ? "o" : "a"}.`);
        setExpanded(false);
      }
    });
  }

  function openMismatch() {
    // Arranca con lo que dice Andes: se corrige a lo que hay.
    setArs(String(roundCents(balance.ars)));
    setUsd(String(roundCents(balance.usd)));
    setWithUsd(false);
    setNote("");
    setError(undefined);
    setCardError(undefined);
    setDone(undefined);
    setOpen(true);
  }

  function submitAdjustment() {
    if (!counted) {
      setError("Revisá los montos: sin puntos de miles y los centavos con coma.");
      return;
    }
    if (!hasDiff) {
      setError("Es igual al saldo de Andes: cargá lo que hay realmente, o cerrá y tocá «Coincide».");
      return;
    }
    startTransition(async () => {
      const res = await submitAccountReconciliation({
        accountId,
        seen: balance,
        counted,
        note,
      });
      if (res.error) {
        if (res.stale) {
          setOpen(false);
          setCardError(res.error);
        } else setError(res.error);
      } else {
        setOpen(false);
        setDone("Listo: el saldo quedó ajustado a lo real.");
        setExpanded(false);
      }
    });
  }

  const diffLines = CURRENCIES.filter((c) => losses[c] !== 0 || gains[c] !== 0).map((c) =>
    losses[c] !== 0
      ? { key: c, loss: true, text: `Pérdida: −${formatMoney(losses[c], c)}` }
      : { key: c, loss: false, text: `Sobrante: +${formatMoney(gains[c], c)}` },
  );

  return (
    <section
      className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors ${FRESHNESS_CARD_CLASS[freshness]}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/60">
            {isCash ? "Arqueo" : "Conciliar saldo"}
          </h2>
          <p className="text-xs text-foreground/50">
            {isCash ? "¿El efectivo contado coincide con Andes?" : "¿El saldo real de la cuenta coincide con Andes?"}
          </p>
        </div>
        <p className="shrink-0 text-right text-sm font-semibold">{totalsText(balance, hasUsd)}</p>
      </div>
      {showActions && (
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
            className="inline-flex h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-foreground/15 bg-background px-2 text-sm font-semibold transition-colors hover:bg-foreground/5 disabled:pointer-events-none disabled:opacity-50"
            onClick={openMismatch}
            disabled={pending}
          >
            ✗ No coincide
          </button>
        </div>
      )}
      {cardError && <FormError>{cardError}</FormError>}
      {done && !cardError && freshness === "fresh" ? (
        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{done}</p>
      ) : last ? (
        <p className="flex gap-1 whitespace-nowrap text-xs text-foreground/50" title={`${last.byName} · ${last.when}`}>
          <span className="min-w-0 truncate">
            {freshness === "fresh" ? "✓ Hecho" : "Último"}: {last.byName} ·{" "}
            <span className={FRESHNESS_TEXT_CLASS[freshness]}>{age}</span>
          </span>
          <span className={`shrink-0 ${STATUS_TEXT[last.status].className}`}>· {STATUS_TEXT[last.status].text}</span>
        </p>
      ) : (
        <p className={`text-xs ${FRESHNESS_TEXT_CLASS.overdue}`}>
          {isCash ? "Todavía no se hizo ningún arqueo." : "Todavía no se hizo ninguna conciliación."}
        </p>
      )}

      {/* En verde, los botones quedan detrás de este link (v186). */}
      {!showActions && (
        <button
          type="button"
          onClick={() => {
            setDone(undefined);
            setExpanded(true);
          }}
          className="self-start text-xs font-medium text-foreground/60 underline"
        >
          {isCash ? "Hacer otro arqueo" : "Hacer otra conciliación"}
        </button>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={isCash ? "El efectivo no coincide" : "El saldo no coincide"}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-foreground/70">
            Andes calcula {totalsText(balance, showUsd)}.{" "}
            {isCash ? "Cargá lo que contaste." : "Cargá el saldo que muestra la cuenta (home banking, app)."}
          </p>
          <TextField
            id="reconcile-ars"
            label={isCash ? "Pesos contados" : "Saldo real en pesos"}
            type="text"
            inputMode="decimal"
            prefix="$"
            hint="Sin puntos de miles; los centavos con coma."
            value={ars}
            onChange={(e) => setArs(e.target.value)}
          />
          {showUsd ? (
            <TextField
              id="reconcile-usd"
              label={isCash ? "Dólares contados" : "Saldo real en dólares"}
              type="text"
              inputMode="decimal"
              prefix="US$"
              value={usd}
              onChange={(e) => setUsd(e.target.value)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setWithUsd(true)}
              className="self-start text-xs font-medium text-foreground/60 underline"
            >
              Controlar también dólares
            </button>
          )}
          {diffLines.length > 0 && (
            <div className="flex flex-col gap-0.5">
              {diffLines.map((l) => (
                <p
                  key={l.key}
                  className={`text-base font-bold ${l.loss ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}
                >
                  {l.text}
                </p>
              ))}
            </div>
          )}
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            {isCash
              ? "¿Sabés qué es? Si es un gasto o un cobro que no se cargó, cancelá y cargalo con «+ Egreso» o «+ Ingreso»: así queda explicado y no cuenta como pérdida."
              : "¿Es algo que no se cargó (comisión, impuesto, débito automático, un cobro)? Cancelá y cargalo con «+ Egreso» o «+ Ingreso»: así queda explicado y no cuenta como pérdida."}
          </p>
          <TextareaField
            id="reconcile-note"
            label="¿Qué pasó? (opcional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
          {hasDiff && counted && (
            <p className="text-xs text-foreground/60">
              Al ajustar, el saldo pasa a {totalsText(counted, showUsd)} y la diferencia queda registrada como{" "}
              {diffLines.some((l) => l.loss) ? "pérdida (resta" : "sobrante (suma"} en el resultado de Reportes). Se
              puede anular después.
            </p>
          )}
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="danger" className="flex-1" onClick={submitAdjustment} disabled={pending}>
              {pending ? "Guardando…" : "Ajustar saldo"}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
