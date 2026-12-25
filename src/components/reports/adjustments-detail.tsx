import Link from "next/link";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import type { ReportAdjustmentItem } from "@/lib/cash-count-queries";

/** "−$ 10.000 · +US$ 20": el ajuste con signo, solo las monedas ajustadas. */
function signedText(t: CurrencyTotals): string {
  return CURRENCIES.filter((c) => t[c] !== 0)
    .map((c) => `${t[c] < 0 ? "−" : "+"}${formatMoney(Math.abs(t[c]), c)}`)
    .join(" · ");
}

function amountsText(t: CurrencyTotals, sign: "−" | "+"): string {
  return CURRENCIES.filter((c) => t[c] !== 0)
    .map((c) => `${sign}${formatMoney(t[c], c)}`)
    .join(" · ");
}

type AccountSummary = {
  key: string;
  accountId: string | null;
  accountName: string;
  count: number;
  losses: CurrencyTotals;
  gains: CurrencyTotals;
};

/** Pérdidas y sobrantes por cuenta (en positivo), pesos y dólares por separado. */
function summarizeByAccount(items: ReportAdjustmentItem[]): AccountSummary[] {
  const map = new Map<string, AccountSummary>();
  for (const it of items) {
    const key = it.accountId ?? `name:${it.accountName}`;
    let s = map.get(key);
    if (!s) {
      s = { key, accountId: it.accountId, accountName: it.accountName, count: 0, losses: { ars: 0, usd: 0 }, gains: { ars: 0, usd: 0 } };
      map.set(key, s);
    }
    s.count += 1;
    for (const c of CURRENCIES) {
      const v = it.adjustment[c];
      if (v < 0) s.losses[c] += -v;
      else s.gains[c] += v;
    }
  }
  return [...map.values()].sort((a, b) => a.accountName.localeCompare(b.accountName, "es"));
}

function AccountName({ accountId, name }: { accountId: string | null; name: string }) {
  if (!accountId) return <span>{name}</span>;
  return (
    <Link href={`/caja/saldos/${accountId}#arqueos`} className="font-medium underline-offset-2 hover:underline">
      {name}
    </Link>
  );
}

/**
 * Detalle de las tarjetas «Pérdidas/Sobrantes por arqueo» de Reportes: los
 * ajustes vigentes del período, resumidos por cuenta y uno por uno. Cada
 * cuenta lleva a sus arqueos, donde se puede anular un ajuste.
 */
export function ReportAdjustmentsDetail({ items }: { items: ReportAdjustmentItem[] }) {
  if (items.length === 0) return null;
  const byAccount = summarizeByAccount(items);
  return (
    <details className="rounded-xl border border-foreground/10 p-3">
      <summary className="cursor-pointer select-none text-sm font-medium">
        Ver de qué cuenta es cada arqueo ({items.length} con ajuste)
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-foreground/50">Por cuenta</p>
          <ul className="divide-y divide-foreground/10">
            {byAccount.map((s) => (
              <li key={s.key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 text-sm">
                <span>
                  <AccountName accountId={s.accountId} name={s.accountName} />{" "}
                  <span className="text-xs text-foreground/50">({s.count})</span>
                </span>
                <span className="flex flex-wrap gap-x-3 tabular-nums">
                  {(s.losses.ars > 0 || s.losses.usd > 0) && (
                    <span className="text-red-600">{amountsText(s.losses, "−")}</span>
                  )}
                  {(s.gains.ars > 0 || s.gains.usd > 0) && (
                    <span className="text-emerald-600">{amountsText(s.gains, "+")}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-foreground/50">Uno por uno (del más nuevo al más viejo)</p>
          <ul className="divide-y divide-foreground/10">
            {items.map((it) => {
              const loss = it.adjustment.ars < 0 || it.adjustment.usd < 0;
              return (
                <li key={it.id} className="flex flex-col gap-0.5 py-2 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span>
                      <AccountName accountId={it.accountId} name={it.accountName} />{" "}
                      <span className="text-xs text-foreground/50">{formatDateTime(it.createdAt)}</span>
                    </span>
                    <span className={`font-semibold tabular-nums ${loss ? "text-red-600" : "text-emerald-600"}`}>
                      {signedText(it.adjustment)}
                    </span>
                  </div>
                  <p className="text-xs text-foreground/60">
                    Contó {it.countedByName}
                    {it.adjustedByName && it.adjustedByName !== it.countedByName && ` · ajustó ${it.adjustedByName}`}
                  </p>
                  {it.note && <p className="text-xs text-foreground/60">Nota: {it.note}</p>}
                  {it.reviewNote && <p className="text-xs text-foreground/60">Revisión: {it.reviewNote}</p>}
                </li>
              );
            })}
          </ul>
        </div>
        <p className="text-xs text-foreground/40">
          Pérdidas y sobrantes se suman por separado: un sobrante no tapa una pérdida. Si un arqueo se cargó mal y
          otro lo corrigió, hay que entrar a la cuenta y tocar «Anular ajuste» en los dos.
        </p>
      </div>
    </details>
  );
}
