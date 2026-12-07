"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextareaField, FormError } from "@/components/ui/fields";
import { SectionTitle } from "@/components/ui/section-title";
import { reviewCashCount, voidCashCountAdjustment } from "@/app/(app)/cash-count-actions";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import {
  cashCountDiff,
  describeCashCountDiff,
  isAdjustmentActive,
  reconciliationNoun,
  summarizeAdjustments,
} from "@/lib/cash-count";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import type { CashCountItem } from "@/lib/cash-count-queries";

function totalsText(t: CurrencyTotals): string {
  return t.usd !== 0 ? `${formatMoney(t.ars, "ars")} · ${formatMoney(t.usd, "usd")}` : formatMoney(t.ars, "ars");
}

/** "−$ 10.000 · +US$ 20": el ajuste con signo, solo las monedas ajustadas. */
function signedText(t: CurrencyTotals): string {
  return CURRENCIES.filter((c) => t[c] !== 0)
    .map((c) => `${t[c] < 0 ? "−" : "+"}${formatMoney(Math.abs(t[c]), c)}`)
    .join(" · ");
}

function totalsLine(label: string, t: CurrencyTotals): string | null {
  const shown = CURRENCIES.filter((c) => t[c] !== 0);
  return shown.length ? `${label}: ${shown.map((c) => formatMoney(t[c], c)).join(" · ")}` : null;
}

const COLLAPSED_COUNT = 5;

/**
 * Historial de arqueos/conciliaciones de una cuenta (ver `CashCount`), en su
 * página de Saldos — solo admins. Los del Home con diferencia se revisan acá:
 * ajustando el saldo a lo contado (la diferencia queda como pérdida o
 * sobrante) o sin ajustar (error de conteo, o ya se cargó lo que faltaba).
 * Un ajuste se puede anular si después aparece la plata (v157).
 */
export function CashCountHistory({ items, isCash }: { items: CashCountItem[]; isCash: boolean }) {
  const noun = reconciliationNoun(isCash);
  const [showAll, setShowAll] = useState(false);
  const [reviewing, setReviewing] = useState<CashCountItem | null>(null);
  const [voiding, setVoiding] = useState<CashCountItem | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function submitReview(adjust: boolean) {
    if (!reviewing) return;
    startTransition(async () => {
      const res = await reviewCashCount(reviewing.id, note, adjust);
      if (res.error) setError(res.error);
      else setReviewing(null);
    });
  }

  function submitVoid() {
    if (!voiding) return;
    startTransition(async () => {
      const res = await voidCashCountAdjustment(voiding.id);
      if (res.error) setError(res.error);
      else setVoiding(null);
    });
  }

  // Plegado: los últimos 5, más cualquier diferencia sin revisar aunque sea vieja.
  const visible = showAll
    ? items
    : items.filter((c, i) => i < COLLAPSED_COUNT || (!c.matches && !c.reviewedAt));
  const { losses, gains } = summarizeAdjustments(items.filter(isAdjustmentActive).map((c) => c.adjustment));
  const lossesLine = totalsLine("Pérdidas", losses);
  const gainsLine = totalsLine("Sobrantes", gains);

  return (
    <section id="arqueos" className="flex scroll-mt-20 flex-col gap-2">
      <SectionTitle>{isCash ? "Arqueos" : "Conciliaciones"}</SectionTitle>
      <p className="text-xs text-foreground/50">
        «Andes» es el saldo de la cuenta en ese momento.
        {isCash && " Los del Home los marca el equipo y un admin decide si ajustar."}
      </p>
      {(lossesLine || gainsLine) && (
        <p className="text-sm">
          {lossesLine && <span className="font-semibold text-red-700 dark:text-red-400">{lossesLine}</span>}
          {lossesLine && gainsLine && <span className="text-foreground/40"> · </span>}
          {gainsLine && <span className="font-semibold text-emerald-700 dark:text-emerald-400">{gainsLine}</span>}
          <span className="text-xs text-foreground/50"> (ajustes vigentes, desde siempre)</span>
        </p>
      )}
      {items.length === 0 ? (
        <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
          Todavía no se hizo ningún {noun}.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((c) => {
            const pendingReview = !c.matches && !c.reviewedAt;
            const active = isAdjustmentActive(c);
            const loss = c.adjustment.ars < 0 || c.adjustment.usd < 0;
            return (
              <li
                key={`${c.id}:${c.reviewedAt ? "r" : "p"}:${c.adjustmentVoidedAt ? "v" : ""}`}
                className={`flex flex-col gap-1.5 rounded-lg border p-3 text-sm ${
                  pendingReview
                    ? "border-red-500/40 bg-red-500/5"
                    : active && loss
                      ? "border-red-500/30"
                      : "border-foreground/10"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{c.countedByName}</p>
                    <p className="text-xs text-foreground/50">
                      {formatDateTime(c.createdAt)}
                      {c.source === "home" && " · desde el Home"}
                    </p>
                  </div>
                  {c.matches ? (
                    <Badge tone="emerald">Coincide</Badge>
                  ) : pendingReview ? (
                    <Badge tone="red">Diferencia sin revisar</Badge>
                  ) : active ? (
                    <Badge tone={loss ? "red" : "emerald"}>{loss ? "Pérdida ajustada" : "Sobrante ajustado"}</Badge>
                  ) : c.adjustmentVoidedAt ? (
                    <Badge tone="amber">Ajuste anulado</Badge>
                  ) : (
                    <Badge tone="amber">Revisada sin ajustar</Badge>
                  )}
                </div>
                <p className="text-xs text-foreground/70">Andes: {totalsText(c.expected)}</p>
                {!c.matches && (
                  <>
                    <p className="text-xs text-foreground/70">
                      {isCash ? "Contado" : "Real"}: {totalsText(c.counted)}
                    </p>
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                      {describeCashCountDiff(cashCountDiff(c.expected, c.counted))}
                    </p>
                  </>
                )}
                {c.note && <p className="text-xs italic text-foreground/70">“{c.note}”</p>}
                {c.adjustedAt && (
                  <p className={`text-xs ${active ? "font-medium text-foreground/80" : "text-foreground/50 line-through"}`}>
                    Saldo ajustado {signedText(c.adjustment)} por {c.adjustedByName ?? "—"}
                    {c.source === "home" && ` · ${formatDateTime(c.adjustedAt)}`}
                  </p>
                )}
                {c.adjustmentVoidedAt && (
                  <p className="text-xs text-foreground/50">
                    Anulado por {c.adjustmentVoidedByName ?? "—"} · {formatDateTime(c.adjustmentVoidedAt)}
                  </p>
                )}
                {c.reviewedAt && c.source === "home" && (
                  <p className="text-xs text-foreground/50">
                    Revisado por {c.reviewedByName ?? "—"} · {formatDateTime(c.reviewedAt)}
                    {c.reviewNote && `: ${c.reviewNote}`}
                  </p>
                )}
                {pendingReview && (
                  <Button
                    variant="secondary"
                    className="h-9 self-start"
                    onClick={() => {
                      setNote("");
                      setError(undefined);
                      setReviewing(c);
                    }}
                  >
                    Revisar
                  </Button>
                )}
                {active && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(undefined);
                      setVoiding(c);
                    }}
                    className="self-start text-xs font-medium text-foreground/60 underline"
                  >
                    Anular ajuste
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {visible.length < items.length && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="self-start text-xs font-medium text-foreground/60 underline"
        >
          Ver todos ({items.length})
        </button>
      )}

      <Modal open={reviewing != null} onClose={() => setReviewing(null)} title="Revisar arqueo">
        <div className="flex flex-col gap-4">
          {reviewing && (
            <p className="text-sm text-foreground/70">
              {reviewing.countedByName}, {formatDateTime(reviewing.createdAt)}:{" "}
              <span className="font-semibold text-red-700 dark:text-red-400">
                {describeCashCountDiff(cashCountDiff(reviewing.expected, reviewing.counted))}
              </span>
              .
            </p>
          )}
          <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-foreground/70">
            <li>
              <strong>Ajustar saldo</strong>: lo contado pasa a ser el saldo y la diferencia queda como pérdida o
              sobrante (resta o suma en Reportes).
            </li>
            <li>
              <strong>Sin ajustar</strong>: fue un error de conteo, o ya se cargó el movimiento que faltaba.
            </li>
          </ul>
          <TextareaField
            id="cash-count-review-note"
            label="¿Qué pasó? (opcional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
          <FormError>{error}</FormError>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="secondary" className="flex-1" onClick={() => submitReview(false)} disabled={pending}>
              Revisado, sin ajustar
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => submitReview(true)} disabled={pending}>
              {pending ? "Guardando…" : "Ajustar saldo"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={voiding != null} onClose={() => setVoiding(null)} title="Anular ajuste">
        <div className="flex flex-col gap-4">
          {voiding && (
            <p className="text-sm text-foreground/70">
              El saldo vuelve a lo que calcula Andes ({signedText({ ars: -voiding.adjustment.ars, usd: -voiding.adjustment.usd })}) y
              la diferencia sale de Reportes. Usalo si apareció la plata o se cargó el movimiento que faltaba. No se
              puede deshacer.
            </p>
          )}
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setVoiding(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="danger" className="flex-1" onClick={submitVoid} disabled={pending}>
              {pending ? "Anulando…" : "Anular ajuste"}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
