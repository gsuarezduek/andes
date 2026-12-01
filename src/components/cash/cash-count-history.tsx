"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextareaField, FormError } from "@/components/ui/fields";
import { SectionTitle } from "@/components/ui/section-title";
import { reviewCashCount } from "@/app/(app)/cash-count-actions";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { cashCountDiff, describeCashCountDiff } from "@/lib/cash-count";
import type { CurrencyTotals } from "@/lib/currency";
import type { CashCountItem } from "@/lib/cash-count-queries";

function totalsText(t: CurrencyTotals): string {
  return t.usd !== 0 ? `${formatMoney(t.ars, "ars")} · ${formatMoney(t.usd, "usd")}` : formatMoney(t.ars, "ars");
}

/**
 * Historial de arqueos de efectivo (ver `CashCount`), en la página de la
 * cuenta de efectivo en Saldos — solo admins. Una diferencia sin revisar se
 * marca revisada acá, con una nota de qué pasó; ahí deja de ser alerta en el
 * Home.
 */
const COLLAPSED_COUNT = 5;

export function CashCountHistory({ items }: { items: CashCountItem[] }) {
  const [showAll, setShowAll] = useState(false);
  const [reviewing, setReviewing] = useState<CashCountItem | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function submitReview() {
    if (!reviewing) return;
    startTransition(async () => {
      const res = await reviewCashCount(reviewing.id, note);
      if (res.error) setError(res.error);
      else setReviewing(null);
    });
  }

  // Plegado: los últimos 5, más cualquier diferencia sin revisar aunque sea vieja.
  const visible = showAll
    ? items
    : items.filter((c, i) => i < COLLAPSED_COUNT || (!c.matches && !c.reviewedAt));

  return (
    <section id="arqueos" className="flex scroll-mt-20 flex-col gap-2">
      <SectionTitle>Arqueos de efectivo</SectionTitle>
      <p className="text-xs text-foreground/50">
        Lo que marca el equipo desde el Home. El saldo es el de la Billetera (efectivo en mano) en ese momento.
      </p>
      {items.length === 0 ? (
        <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
          Todavía nadie hizo un arqueo.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((c) => {
            const pendingReview = !c.matches && !c.reviewedAt;
            return (
              <li
                key={`${c.id}:${c.reviewedAt ? "r" : "p"}`}
                className={`flex flex-col gap-1.5 rounded-lg border p-3 text-sm ${pendingReview ? "border-red-500/40 bg-red-500/5" : "border-foreground/10"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{c.countedByName}</p>
                    <p className="text-xs text-foreground/50">{formatDateTime(c.createdAt)}</p>
                  </div>
                  {c.matches ? (
                    <Badge tone="emerald">Coincide</Badge>
                  ) : pendingReview ? (
                    <Badge tone="red">Diferencia sin revisar</Badge>
                  ) : (
                    <Badge tone="amber">Diferencia revisada</Badge>
                  )}
                </div>
                <p className="text-xs text-foreground/70">Andes: {totalsText(c.expected)}</p>
                {!c.matches && (
                  <>
                    <p className="text-xs text-foreground/70">Contado: {totalsText(c.counted)}</p>
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                      {describeCashCountDiff(cashCountDiff(c.expected, c.counted))}
                    </p>
                  </>
                )}
                {c.note && <p className="text-xs italic text-foreground/70">“{c.note}”</p>}
                {c.reviewedAt && (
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
                    Marcar revisado
                  </Button>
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

      <Modal open={reviewing != null} onClose={() => setReviewing(null)} title="Marcar arqueo revisado">
        <div className="flex flex-col gap-4">
          {reviewing && (
            <p className="text-sm text-foreground/70">
              {reviewing.countedByName}, {formatDateTime(reviewing.createdAt)}:{" "}
              {describeCashCountDiff(cashCountDiff(reviewing.expected, reviewing.counted))}. Deja de figurar como alerta
              en el Home.
            </p>
          )}
          <TextareaField
            id="cash-count-review-note"
            label="¿Qué pasó? (opcional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setReviewing(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={submitReview} disabled={pending}>
              {pending ? "Guardando…" : "Marcar revisado"}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
