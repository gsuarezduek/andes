"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { formatArs, formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { formatDateTime } from "@/lib/datetime";
import { applyCashDiscountBulk } from "@/app/(app)/rentals/[id]/cash-discount-actions";

type Row = {
  id: string;
  clientName: string;
  bookingId: string | null;
  vehicleLabel: string;
  status: "reserved" | "active" | "finished";
  endAt: string;
  total: number | null;
  charged: number;
  nextAmount: number;
  balance: number;
  /** Moneda del total y del saldo (v279): pesos y dólares no se suman. */
  currency: Currency;
};

const STATUS_LABEL: Record<Row["status"], string> = {
  reserved: "Reservada",
  active: "En curso",
  finished: "Finalizada",
};

/**
 * Lista de Caja → "Descuento en efectivo sin marcar", con corrección en lote
 * (v200). Siempre montada, también vacía: así el resultado del lote sigue a la
 * vista cuando la página se recarga sin las reservas corregidas.
 */
export function MissedCashDiscountList({
  accountName,
  percent,
  rentals,
}: {
  accountName: string;
  percent: number;
  rentals: Row[];
}) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(rentals.map((r) => r.id)),
  );
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{
    applied: number;
    failed: { id: string; error: string }[];
  } | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const chosen = rentals.filter((r) => selected.has(r.id));
  const totalIn = (currency: Currency) =>
    chosen.filter((r) => r.currency === currency).reduce((a, r) => a + r.balance, 0);
  const totalText = (["ars", "usd"] as const)
    .filter((c) => chosen.some((r) => r.currency === c))
    .map((c) => formatMoney(totalIn(c), c))
    .join(" + ");
  const allSelected = chosen.length === rentals.length;
  const nameById = new Map(rentals.map((r) => [r.id, r.clientName]));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit() {
    setError(undefined);
    start(async () => {
      const res = await applyCashDiscountBulk(chosen.map((r) => r.id));
      setConfirming(false);
      if (res.error) setError(res.error);
      else {
        setResult({ applied: res.applied ?? 0, failed: res.failed ?? [] });
        setSelected(new Set());
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {result && (
        <div className="flex flex-col gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
          <p className="font-semibold">
            {result.applied === 1
              ? "Se corrigió 1 reserva."
              : `Se corrigieron ${result.applied} reservas.`}
          </p>
          {result.failed.map((f) => (
            <p key={f.id} className="text-xs text-red-700 dark:text-red-400">
              {nameById.get(f.id) ?? f.id}: {f.error}
            </p>
          ))}
        </div>
      )}

      {rentals.length === 0 && (
        <p className="rounded-xl border border-foreground/10 px-4 py-3 text-sm text-foreground/60">
          No hay reservas con el descuento en {accountName.toLowerCase()} sin
          marcar.
        </p>
      )}

      {rentals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-foreground/70">
            {rentals.length === 1 ? "1 reserva" : `${rentals.length} reservas`}{" "}
            · revisá cada una antes de corregir.
          </p>
          <button
            type="button"
            className="text-sm font-medium underline"
            onClick={() =>
              setSelected(
                allSelected ? new Set() : new Set(rentals.map((r) => r.id)),
              )
            }
          >
            {allSelected ? "Quitar todas" : "Elegir todas"}
          </button>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {rentals.map((r) => (
          <li
            key={r.id}
            className="flex items-start gap-3 rounded-xl border border-foreground/10 p-3 text-sm"
          >
            <input
              type="checkbox"
              aria-label={`Corregir la reserva de ${r.clientName}`}
              className="mt-1 size-5 shrink-0"
              checked={selected.has(r.id)}
              onChange={() => toggle(r.id)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Link
                href={`/rentals/${r.id}`}
                className="truncate font-medium underline-offset-2 hover:underline"
              >
                {r.clientName}
                {r.bookingId ? (
                  <span className="font-normal text-foreground/50">
                    {" "}
                    · #{r.bookingId}
                  </span>
                ) : null}
              </Link>
              <p className="text-xs text-foreground/50">
                {r.vehicleLabel} · {STATUS_LABEL[r.status]} · devolución{" "}
                {formatDateTime(new Date(r.endAt))}
              </p>
              <p className="text-xs text-foreground/70">
                {r.total != null ? `Total ${formatMoney(r.total, r.currency)} · ` : ""}Cobrado
                en {accountName.toLowerCase()} {formatArs(r.charged)} → cancela{" "}
                {formatArs(r.nextAmount)}
              </p>
            </div>
            <p className="shrink-0 text-right text-xs">
              <span className="block text-foreground/50">Saldo</span>
              <span className="font-semibold">
                {formatMoney(r.balance, r.currency)} → {r.currency === "usd" ? "US$ 0" : "$ 0"}
              </span>
            </p>
          </li>
        ))}
      </ul>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {rentals.length > 0 && (
        <Button
          type="button"
          disabled={chosen.length === 0 || pending}
          onClick={() => setConfirming(true)}
          className="w-full sm:w-auto"
        >
          Corregir{" "}
          {chosen.length === 1 ? "1 reserva" : `${chosen.length} reservas`}
        </Button>
      )}

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Aplicar el descuento en efectivo"
      >
        <p className="text-sm text-foreground/80">
          A {chosen.length === 1 ? "1 reserva" : `${chosen.length} reservas`} se
          les aplica el {percent}% de descuento en {accountName.toLowerCase()}{" "}
          al pago ya cargado: {totalText} de saldo pasan a 0. Lo
          cobrado en Caja no cambia; queda registrado con tu nombre y se puede
          deshacer desde cada reserva.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => setConfirming(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            className="flex-1"
            disabled={pending}
            onClick={submit}
          >
            {pending ? "Corrigiendo…" : "Corregir"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
