"use client";

import { useState } from "react";
import { ConfirmDeleteCard } from "@/components/ui/confirm-delete-card";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { deleteFundMovement } from "@/app/(app)/caja/fund-actions";
import type { FundMovementRow } from "@/lib/investment-funds-queries";
import { RowTransition } from "@/components/ui/row-transition";

/**
 * Historial de depósitos/retiros/rendimientos de fondos de una cuenta (ver
 * `FundsSection`). Eliminar pide un motivo y deja el movimiento fuera del
 * saldo del fondo — y, si es un rendimiento, también del saldo de la cuenta
 * y de Reportes (no se edita: se elimina y se vuelve a cargar, mismo criterio
 * que Traspasos).
 *
 * `onBalance`: cuenta que rinde sobre el saldo (v191), sin fondo — solo
 * rendimientos, y sin hablar de "fondo".
 */
export function FundMovementList({ movements, onBalance = false }: { movements: FundMovementRow[]; onBalance?: boolean }) {
  if (movements.length === 0) {
    return (
      <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">
        {onBalance ? "Todavía no hay rendimientos." : "Todavía no hay movimientos de fondos."}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {movements.map((m) => (
        <FundMovementItem key={m.id} movement={m} onBalance={onBalance} />
      ))}
    </ul>
  );
}

function FundMovementItem({ movement: m, onBalance }: { movement: FundMovementRow; onBalance: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const isYield = m.type === "yield";
  const adds = m.type === "deposit" || (isYield && m.amount > 0);
  const label = isYield
    ? m.amount > 0
      ? "Rendimiento"
      : onBalance
        ? "Pérdida"
        : "Pérdida del fondo"
    : m.type === "deposit"
      ? "Depósito"
      : "Retiro";
  const amountText = formatMoney(Math.abs(m.amount), m.currency);

  if (confirming) {
    return (
      <ConfirmDeleteCard
        message={
          <>
            ¿Eliminar {isYield ? "esta línea" : `este ${label.toLowerCase()}`} de {amountText}?{" "}
            {isYield
              ? onBalance
                ? "Deja de contar en el saldo de la cuenta y en Reportes."
                : "Deja de contar en el saldo del fondo, en el de la cuenta y en Reportes."
              : "Deja de contar en el saldo del fondo."}
          </>
        }
        action={deleteFundMovement.bind(null, m.id)}
        onCancel={() => setConfirming(false)}
        requireNote
      />
    );
  }

  return (
    <RowTransition>
      <li
        className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-sm ${
          isYield ? (adds ? "border-emerald-500/40" : "border-red-500/40") : "border-foreground/10"
        }`}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {label}
            {m.note ? ` — ${m.note}` : ""}
          </p>
          {isYield && m.reportedBalance != null && (
            <p className="mt-0.5 text-xs text-foreground/60">Saldo real: {formatMoney(m.reportedBalance, m.currency)}</p>
          )}
          <p className="mt-0.5 text-xs text-foreground/50">
            {formatDateTime(m.createdAt)} · {m.createdByName}
            {m.apiTokenName ? ` · vía agente «${m.apiTokenName}»` : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`font-semibold ${adds ? "text-emerald-600" : "text-red-600"}`}>
            {adds ? "+" : "−"}
            {amountText}
          </p>
          <button type="button" onClick={() => setConfirming(true)} className="text-xs text-foreground/40 hover:text-red-600">
            Eliminar
          </button>
        </div>
      </li>
    </RowTransition>
  );
}
