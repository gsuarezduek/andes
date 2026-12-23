"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { formatArs, formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { formatDateTime } from "@/lib/datetime";
import { applyCashDiscount, undoCashDiscount } from "@/app/(app)/rentals/[id]/cash-discount-actions";

export type CashDiscountFixOffer = {
  accountName: string;
  percent: number;
  charged: number;
  nextAmount: number;
  balanceBefore: number;
  balanceAfter: number;
  /** Moneda del saldo (v279); en dólares, lo que pasa a saldar la línea en US$. */
  currency?: Currency;
  nextUsdValue?: number;
};

export type CashDiscountAppliedLine = {
  index: number;
  methodName: string;
  percent: number;
  charged: number;
  amount: number;
  /** Lo que salda en dólares, en una reserva en dólares (v279). */
  usdValue?: number;
  byName: string;
  at: string;
};

/**
 * Descuento en efectivo que no se marcó al cargar el pago (v200). El admin lo
 * aplica después: la línea pasa a cancelar el saldo y lo cobrado en Caja no
 * cambia. Lo aplicado queda a la vista de todos, con quién y cuándo.
 */
export function CashDiscountFix({
  rentalId,
  offer,
  applied,
  isAdmin,
}: {
  rentalId: string;
  offer: CashDiscountFixOffer | null;
  applied: CashDiscountAppliedLine[];
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [undoIndex, setUndoIndex] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  if (!offer && applied.length === 0) return null;

  function submit() {
    setError(undefined);
    start(async () => {
      const res = await applyCashDiscount(rentalId);
      if (res.error) setError(res.error);
      else setOpen(false);
    });
  }

  function undo(index: number) {
    setError(undefined);
    start(async () => {
      const res = await undoCashDiscount(rentalId, index);
      if (res.error) setError(res.error);
      setUndoIndex(null);
    });
  }

  return (
    <>
      {applied.map((l) => (
        <div key={l.index} className="flex flex-col gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
          <p className="font-semibold">
            Descuento en {l.methodName.toLowerCase()} aplicado ({l.percent}%)
          </p>
          <p className="text-xs text-foreground/70">
            Se cobraron {formatArs(l.charged)} y cancelan {formatArs(l.amount)}
            {l.usdValue != null ? ` (${formatMoney(l.usdValue, "usd")})` : ""} del alquiler.
          </p>
          <p className="text-xs text-foreground/60">
            Por {l.byName} · {formatDateTime(new Date(l.at))}
          </p>
          {isAdmin && undoIndex !== l.index && (
            <button type="button" onClick={() => setUndoIndex(l.index)} className="self-start text-xs font-medium text-foreground/60 underline">
              Deshacer
            </button>
          )}
          {isAdmin && undoIndex === l.index && (
            <div className="mt-1 flex flex-col gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
              <p>¿Deshacer el descuento? El pago vuelve a cancelar {formatArs(l.charged)} y la diferencia figura otra vez como saldo.</p>
              <div className="flex gap-2">
                <Button type="button" variant="danger" disabled={pending} onClick={() => undo(l.index)} className="flex-1">
                  Sí, deshacer
                </Button>
                <Button type="button" variant="secondary" disabled={pending} onClick={() => setUndoIndex(null)} className="flex-1">
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}

      {isAdmin && offer && (
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          Aplicar {offer.percent}% de descuento en {offer.accountName.toLowerCase()}
        </Button>
      )}

      {error && !open && <p className="text-xs font-medium text-red-600">{error}</p>}

      {offer && (
        <Modal open={open} onClose={() => setOpen(false)} title="Descuento en efectivo">
          <div className="flex flex-col gap-2 text-sm text-foreground/80">
            <p>
              El cliente pagó en {offer.accountName.toLowerCase()} con el {offer.percent}% de descuento, pero el pago se cargó
              sin marcarlo.
            </p>
            <ul className="flex flex-col gap-1 rounded-lg border border-foreground/10 p-3">
              <li className="flex justify-between gap-3">
                <span>Cobrado (queda igual en Caja)</span>
                <strong>{formatArs(offer.charged)}</strong>
              </li>
              <li className="flex justify-between gap-3">
                <span>Cancela del alquiler</span>
                <strong>
                  {formatArs(offer.nextAmount)}
                  {offer.nextUsdValue != null ? ` (${formatMoney(offer.nextUsdValue, "usd")})` : ""}
                </strong>
              </li>
              <li className="flex justify-between gap-3">
                <span>Saldo</span>
                <strong>
                  {formatMoney(offer.balanceBefore, offer.currency ?? "ars")} →{" "}
                  {formatMoney(offer.balanceAfter, offer.currency ?? "ars")}
                </strong>
              </li>
            </ul>
            <p className="text-xs text-foreground/60">Queda registrado con tu nombre y se puede deshacer.</p>
          </div>
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          <div className="mt-4 flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" className="flex-1" disabled={pending} onClick={submit}>
              {pending ? "Guardando…" : "Aplicar descuento"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
