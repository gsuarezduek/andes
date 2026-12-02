"use client";

import { useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { SectionTitle } from "@/components/ui/section-title";
import { ChevronRightIcon } from "@/components/ui/icons";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import type { CashOffsetRow, OffsetAccountRef } from "@/lib/cash";

/**
 * Bloque "Compensaciones" de Movimientos (pedido del dueño): las
 * compensaciones entre cuentas corrientes del período, a la vista pero
 * **sin sumar** en Ingresos/Egresos, Saldos, Reportes ni el CSV — no mueven
 * caja. Una fila por compensación (pago a una cuenta ⇄ deuda con la otra).
 * Solo lectura: se eliminan desde la página de cualquiera de las dos cuentas.
 */
export function OffsetMovementsSection({ offsets }: { offsets: CashOffsetRow[] }) {
  if (offsets.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <SectionTitle>Compensaciones ({offsets.length})</SectionTitle>
        <span className="text-xs text-violet-700 dark:text-violet-300">No mueven caja · no suman</span>
      </div>
      <ul className="flex flex-col gap-2">
        {offsets.map((o) => (
          <OffsetRow key={o.id} offset={o} />
        ))}
      </ul>
    </section>
  );
}

function OffsetRow({ offset }: { offset: CashOffsetRow }) {
  const [open, setOpen] = useState(false);
  const payee = offset.payee?.name ?? "—";
  const creditor = offset.creditor?.name ?? "—";

  return (
    <li className="rounded-lg border border-violet-500/30 bg-violet-500/5 text-sm">
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 px-3 py-2 text-left">
        <div className="min-w-0 flex-1">
          <p className="truncate">{offset.description}</p>
          <p className="mt-0.5 text-xs text-foreground/60">
            Pago a {payee} ⇄ deuda con {creditor}
          </p>
          <p className="text-xs text-foreground/50">{formatDateTime(offset.createdAt)}</p>
        </div>
        <span className="shrink-0 font-semibold text-violet-700 dark:text-violet-300">
          {formatMoney(offset.amount, offset.currency)}
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-foreground/30" />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Compensación">
        <div className="flex flex-col gap-3 text-sm">
          <p className="font-medium">{offset.description}</p>
          <p className="text-lg font-semibold text-violet-700 dark:text-violet-300">
            {formatMoney(offset.amount, offset.currency)}
          </p>
          <dl className="flex flex-col gap-2">
            <DetailRow label="Pago a">
              <AccountLink account={offset.payee} />
            </DetailRow>
            <DetailRow label="Deuda cargada a">
              <AccountLink account={offset.creditor} />
            </DetailRow>
            <DetailRow label="Cargado por">
              {offset.createdByName} · {formatDateTime(offset.createdAt)}
            </DetailRow>
          </dl>
          <p className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-xs text-violet-800 dark:text-violet-300">
            No pasó plata por la caja: es un pago a {payee} y la misma deuda con {creditor}. No suma en los
            totales de Ingresos ni Egresos. Para eliminarla, entrá a cualquiera de las dos cuentas.
          </p>
        </div>
      </Modal>
    </li>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-foreground/50">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function AccountLink({ account }: { account: OffsetAccountRef | null }) {
  if (!account) return <>—</>;
  if (!account.href) return <>{account.name}</>;
  return (
    <Link href={account.href} className="underline hover:text-foreground/70">
      {account.name}
    </Link>
  );
}
