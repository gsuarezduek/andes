"use client";

import { useState, type ComponentProps } from "react";
import { formatMoney } from "@/lib/contract";
import { CURRENCIES, type Currency, type CurrencyTotals } from "@/lib/currency";
import {
  accountCommissionSummary,
  accountExpensesByCategory,
  accountYieldSummary,
  type AccountCategoryRow,
  type AccountLedgerEntry,
} from "@/lib/account-ledger";
import { invoicingMonthLabel } from "@/lib/invoicing-period";
import { MovementRow } from "./movement-row";
import { FundYieldLedgerItem } from "./fund-yield-ledger-item";

type MovementRowProps = ComponentProps<typeof MovementRow>;
type ListProps = {
  paymentMethods: MovementRowProps["paymentMethods"];
  expenseCategories: MovementRowProps["expenseCategories"];
};

/** Pesos siempre; dólares solo si hay. `signed`: con "+" / "−" adelante. */
export function totalsText(t: CurrencyTotals, signed = false): string {
  return CURRENCIES.filter((c) => c === "ars" || t[c] !== 0)
    .map((c) =>
      signed && t[c] !== 0 ? `${t[c] < 0 ? "−" : "+"}${formatMoney(Math.abs(t[c]), c)}` : formatMoney(t[c], c),
    )
    .join(" · ");
}

export function Stat({ label, value, tone, hint }: { label: string; value: string; tone: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-foreground/60">{label}</p>
      <p className={`text-sm font-semibold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="text-[11px] text-foreground/50">{hint}</p>}
    </div>
  );
}

/** Recuadro del resumen de una pestaña: la leyenda del período arriba. */
export function SummaryCard({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-foreground/10 p-3">
      <p className="text-xs text-foreground/50">{caption}</p>
      {children}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">{children}</p>;
}

const PAGE = 20;

/** Lista de egresos con «Ver todos» si son muchos. */
function MovementList({ movements, ...lists }: ListProps & { movements: MovementRowProps["movement"][] }) {
  const [all, setAll] = useState(false);
  const shown = all ? movements : movements.slice(0, PAGE);
  return (
    <>
      <ul className="flex flex-col gap-2">
        {shown.map((m) => (
          <MovementRow key={m.id} movement={m} tone="red" {...lists} />
        ))}
      </ul>
      {shown.length < movements.length && (
        <button type="button" onClick={() => setAll(true)} className="self-start text-xs font-medium text-foreground/60 underline">
          Ver todas ({movements.length})
        </button>
      )}
    </>
  );
}

/**
 * Pestaña «Comisiones» de una cuenta (v196): lo que se fue en comisiones en el
 * período, las automáticas del medio de pago y las cargadas a mano en una
 * categoría de comisiones, y cuánto representan sobre lo ingresado.
 */
export function AccountCommissionsPanel({
  entries,
  caption,
  commissionCategoryIds,
  ...lists
}: ListProps & { entries: AccountLedgerEntry[]; caption: string; commissionCategoryIds: string[] }) {
  const s = accountCommissionSummary(entries, commissionCategoryIds);
  return (
    <div className="flex flex-col gap-3">
      <SummaryCard caption={caption}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat
            label="Total en comisiones"
            value={totalsText(s.total)}
            tone="text-red-700 dark:text-red-400"
            hint={
              s.incomeShare != null
                ? `${(s.incomeShare * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })} % de lo ingresado`
                : undefined
            }
          />
          <Stat label="Automáticas" value={totalsText(s.automatic)} tone="text-foreground/80" hint="las genera el medio de pago" />
          <Stat label="Cargadas a mano" value={totalsText(s.manual)} tone="text-foreground/80" hint="en una categoría de comisiones" />
        </div>
      </SummaryCard>
      {s.movements.length === 0 ? (
        <Empty>Sin comisiones en este período.</Empty>
      ) : (
        <MovementList movements={s.movements} {...lists} />
      )}
    </div>
  );
}

/**
 * Pestaña «Rendimientos» de una cuenta (v196): ganancias, pérdidas y neto del
 * período, el neto de cada mes si el período abarca más de uno, y la lista.
 * Se cargan y se eliminan desde el bloque de rendimientos o de fondos.
 */
export function AccountYieldsPanel({
  entries,
  caption,
  onBalance,
}: {
  entries: AccountLedgerEntry[];
  caption: string;
  onBalance: boolean;
}) {
  const s = accountYieldSummary(entries);
  const hasLosses = s.losses.ars !== 0 || s.losses.usd !== 0;
  return (
    <div className="flex flex-col gap-3">
      <SummaryCard caption={caption}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Rendimiento neto" value={totalsText(s.net, true)} tone="text-violet-700 dark:text-violet-400" />
          {hasLosses && (
            <>
              <Stat label="Ganancias" value={totalsText(s.gains)} tone="text-emerald-700 dark:text-emerald-400" />
              <Stat label="Pérdidas" value={totalsText(s.losses)} tone="text-red-700 dark:text-red-400" />
            </>
          )}
          <Stat label="Cargas" value={String(s.rows.length)} tone="text-foreground/80" />
        </div>
        {s.byMonth.length > 1 && (
          <ul className="flex flex-col gap-1 border-t border-foreground/10 pt-2 text-sm">
            {s.byMonth.map((m) => (
              <li key={m.key} className="flex justify-between gap-3">
                <span className="text-foreground/70">{invoicingMonthLabel(m.key)}</span>
                <span className="font-medium tabular-nums">{totalsText(m.net, true)}</span>
              </li>
            ))}
          </ul>
        )}
      </SummaryCard>
      {s.rows.length === 0 ? (
        <Empty>Sin rendimientos en este período.</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {s.rows.map((r) => (
            <FundYieldLedgerItem key={r.id} movement={r} onBalance={onBalance} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CategoryItem({
  row,
  currency,
  max,
  sum,
  ...lists
}: ListProps & { row: AccountCategoryRow; currency: Currency; max: number; sum: number }) {
  const share = sum > 0 ? row.total / sum : 0;
  return (
    <li>
      <details className="group rounded-lg border border-foreground/10">
        <summary className="flex cursor-pointer list-none flex-col gap-1.5 px-3 py-2 [&::-webkit-details-marker]:hidden">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className={`min-w-0 truncate font-medium ${row.id ? "" : "text-foreground/60"}`}>{row.name}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-semibold">{formatMoney(row.total, currency)}</span>
              <span className="ml-2 text-xs text-foreground/50">
                {(share * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %
              </span>
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-foreground/5">
            <div className="h-1.5 rounded-full bg-red-500/60" style={{ width: `${max > 0 ? (row.total / max) * 100 : 0}%` }} />
          </div>
          <span className="text-[11px] text-foreground/50 group-open:hidden">
            {row.movements.length} {row.movements.length === 1 ? "egreso" : "egresos"} · tocá para ver
          </span>
        </summary>
        <div className="flex flex-col gap-2 border-t border-foreground/10 p-2">
          <MovementList movements={row.movements} {...lists} />
        </div>
      </details>
    </li>
  );
}

/**
 * Pestaña «Por categoría» de una cuenta (v196): los egresos del período
 * agrupados por categoría, de mayor a menor, con su peso sobre el total;
 * pesos y dólares por separado. Cada categoría se abre con sus egresos.
 */
export function AccountCategoriesPanel({
  entries,
  caption,
  ...lists
}: ListProps & { entries: AccountLedgerEntry[]; caption: string }) {
  const byCurrency = accountExpensesByCategory(entries, new Map(lists.expenseCategories.map((c) => [c.id, c.name])));
  const sections = CURRENCIES.filter((c) => c === "ars" || byCurrency[c].length > 0);
  if (byCurrency.ars.length === 0 && byCurrency.usd.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs text-foreground/50">{caption}</p>
        <Empty>Sin egresos en este período.</Empty>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {sections.map((c) => {
        const rows = byCurrency[c];
        const sum = rows.reduce((a, r) => a + r.total, 0);
        const max = rows[0]?.total ?? 0;
        return (
          <div key={c} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-xs text-foreground/50">
                {caption}
                {sections.length > 1 ? (c === "usd" ? " · en dólares" : " · en pesos") : ""}
              </p>
              <p className="text-sm font-semibold tabular-nums text-red-700 dark:text-red-400">
                {formatMoney(sum, c)}
              </p>
            </div>
            {rows.length === 0 ? (
              <Empty>Sin egresos en pesos en este período.</Empty>
            ) : (
              <ul className="flex flex-col gap-2">
                {rows.map((r) => (
                  <CategoryItem key={r.id ?? "none"} row={r} currency={c} max={max} sum={sum} {...lists} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
