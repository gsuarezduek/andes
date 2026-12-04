import type { CashMovementType } from "@prisma/client";
import Link from "next/link";
import { formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { AUTO_IMPORT_CREATOR_LABEL } from "@/lib/cash";
import { ConfirmPaymentInline } from "@/components/rentals/confirm-payment-inline";
import type { ConfirmablePaymentMethod } from "@/components/cash/confirm-payment-method-form";
import { InvoiceRequestControl } from "@/components/cash/invoice-request-control";
import { Badge } from "@/components/ui/badge";
import { CURRENCIES, type Currency, type CurrencyTotals } from "@/lib/currency";
import { groupRentalMovements, guaranteeStage, type GuaranteeStage } from "@/lib/rental-payment-groups";

type PaymentHistoryRow = {
  id: string;
  type: CashMovementType;
  description: string;
  amount: number;
  currency: Currency;
  paymentMethodName: string;
  paymentMethodNote: string | null;
  needsConfirmation: boolean;
  createdByName: string | null;
  createdAt: Date;
  // Facturación (ver Caja → Facturación). `invoiceEligible` = ingreso que no
  // es una garantía (las garantías no se facturan).
  invoiceEligible: boolean;
  needsInvoice: boolean;
  invoicedAt: Date | null;
  invoicingName: string | null;
  invoicingCuit: string | null;
  accountAutoInvoice: boolean;
  // Garantía (ver `groupRentalMovements`).
  isGuarantee: boolean;
  guaranteeSourceId: string | null;
  guaranteeResolvedAt: Date | null;
};

const STAGE_LABELS: Record<GuaranteeStage, string> = {
  taken: "Garantía recibida",
  returned: "Garantía devuelta al cliente",
  charged: "Cobrado de la garantía",
};

/** "$ 100.000 + US$ 50": cada moneda por separado, nunca sumadas. */
function totalsLabel(totals: CurrencyTotals): string {
  const parts = CURRENCIES.filter((c) => totals[c] !== 0).map((c) => formatMoney(totals[c], c));
  return parts.length > 0 ? parts.join(" + ") : formatMoney(0, "ars");
}

/** Historial de cobros de esta reserva (entrega, devolución y pagos sueltos
 *  cargados desde el botón "Agregar pago") — quién lo cargó y cuándo. Misma
 *  fuente que Caja (CashMovement.rentalId), así nunca se desincroniza. Los
 *  pagos del alquiler y la garantía van en bloques separados: la garantía se
 *  devuelve, no paga el auto. */
export function PaymentHistorySection({
  movements,
  paymentMethods,
}: {
  movements: PaymentHistoryRow[];
  paymentMethods: ConfirmablePaymentMethod[];
}) {
  if (movements.length === 0) return null;
  const { rental, rentalTotal, guarantee, guaranteeHeld, other } = groupRentalMovements(movements);
  const isHeld = CURRENCIES.some((c) => guaranteeHeld[c] !== 0);

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold">Pagos del alquiler</h3>
          <span className="text-sm font-semibold">{totalsLabel(rentalTotal)}</span>
        </div>
        {rental.length === 0 ? (
          <p className="rounded-xl border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
            Todavía no hay pagos del alquiler.
          </p>
        ) : (
          <ul className="divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {rental.map((m) => (
              <MovementItem key={m.id} movement={m} paymentMethods={paymentMethods} />
            ))}
          </ul>
        )}
      </section>

      {guarantee.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-violet-500/40 bg-violet-500/5">
          <div className="border-b border-violet-500/25 bg-violet-500/10 px-4 py-2.5 text-violet-800 dark:text-violet-300">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-sm font-semibold">Garantía</h3>
              <span className="text-right text-sm font-semibold">
                {isHeld ? `A devolver: ${totalsLabel(guaranteeHeld)}` : "Cerrada"}
              </span>
            </div>
            <p className="text-xs">No cuenta como pago del alquiler.</p>
          </div>
          <ul className="divide-y divide-violet-500/20">
            {guarantee.map((m) => (
              <MovementItem key={m.id} movement={m} paymentMethods={paymentMethods} />
            ))}
          </ul>
          {isHeld && (
            <Link
              href="/caja?tab=garantias"
              className="block border-t border-violet-500/25 px-4 py-2.5 text-xs font-medium text-violet-800 underline dark:text-violet-300"
            >
              Devolver o cobrar en Caja → Garantías
            </Link>
          )}
        </section>
      )}

      {other.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Otros movimientos</h3>
          <ul className="divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {other.map((m) => (
              <MovementItem key={m.id} movement={m} paymentMethods={paymentMethods} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MovementItem({
  movement: m,
  paymentMethods,
}: {
  movement: PaymentHistoryRow;
  paymentMethods: ConfirmablePaymentMethod[];
}) {
  const stage = guaranteeStage(m);
  const isOut = m.type === "expense";
  const isOther = stage == null && m.type !== "income";
  return (
    <li className="flex flex-col gap-2 px-4 py-2.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {stage && <p className="font-medium">{STAGE_LABELS[stage]}</p>}
          {isOther && <p className="font-medium">{m.description}</p>}
          <p>
            {isOut ? "Cuenta de origen" : "Cuenta destino"}: {m.paymentMethodName}
            {m.paymentMethodNote ? ` (${m.paymentMethodNote})` : ""}
          </p>
          <p className="text-xs text-foreground/50">
            Cargado por: {m.createdByName ?? AUTO_IMPORT_CREATOR_LABEL} · {formatDateTime(m.createdAt)}
          </p>
          {m.needsConfirmation && (
            <div className="mt-1 flex flex-col items-start gap-1">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Falta confirmar el medio de pago real.
              </p>
              <ConfirmPaymentInline movementId={m.id} paymentMethods={paymentMethods} />
            </div>
          )}
        </div>
        <span className="shrink-0 font-medium">
          {isOut ? "− " : ""}
          {formatMoney(m.amount, m.currency)}
        </span>
      </div>
      {m.invoiceEligible && (
        <div className="flex flex-col items-start gap-1.5">
          {m.needsInvoice && (
            <span className="flex flex-wrap items-center gap-1.5 text-xs">
              {m.invoicedAt ? <Badge tone="emerald">Facturado</Badge> : <Badge tone="amber">A facturar</Badge>}
              {(m.invoicingName || m.invoicingCuit) && (
                <span className="text-foreground/50">
                  a {m.invoicingName ?? "—"}
                  {m.invoicingCuit ? ` · CUIT ${m.invoicingCuit}` : ""}
                </span>
              )}
            </span>
          )}
          <InvoiceRequestControl
            key={`${m.needsInvoice}:${m.invoicingName ?? ""}:${m.invoicingCuit ?? ""}`}
            movementId={m.id}
            needsInvoice={m.needsInvoice}
            invoiced={m.invoicedAt != null}
            invoicingName={m.invoicingName}
            invoicingCuit={m.invoicingCuit}
            accountAutoInvoice={m.accountAutoInvoice}
          />
        </div>
      )}
    </li>
  );
}
