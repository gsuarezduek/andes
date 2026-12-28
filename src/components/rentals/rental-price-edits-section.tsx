import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { formatDateTime } from "@/lib/datetime";

export type RentalPriceEditRow = {
  id: string;
  previousTotal: number | null;
  newTotal: number;
  previousCurrency: Currency;
  currency: Currency;
  summary: string;
  afterHandover: boolean;
  afterReturn: boolean;
  createdByName: string;
  createdAt: Date;
};

/** Historial de «Editar precio y extras» (v229) y de las correcciones del total (v295). No se muestra si nunca se editó. */
export function RentalPriceEditsSection({ edits }: { edits: RentalPriceEditRow[] }) {
  if (edits.length === 0) return null;
  return (
    <div className="rounded-xl border border-foreground/10 bg-foreground/[0.03] p-4">
      <p className="text-xs font-medium text-foreground/70">Cambios de precio</p>
      <ul className="mt-2 flex flex-col gap-2">
        {edits.map((e) => (
          <li key={e.id} className="rounded-lg bg-foreground/[0.04] px-3 py-2 text-sm">
            <p className="font-medium">
              {e.previousTotal != null ? `${formatMoney(e.previousTotal, e.previousCurrency)} → ` : "Total "}
              {formatMoney(e.newTotal, e.currency)}
              {e.afterReturn ? " · con la reserva finalizada" : e.afterHandover ? " · con el auto entregado" : ""}
            </p>
            <p className="text-xs text-foreground/70">{e.summary}</p>
            <p className="text-xs text-foreground/50">
              {e.createdByName} · {formatDateTime(e.createdAt)}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
