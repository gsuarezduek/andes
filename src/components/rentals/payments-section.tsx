import { Row } from "@/components/ui/row";
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { agreedDiscountLabel, type AgreedDiscount } from "@/lib/agreed-discount";
import type { AgreedGuarantee, RentalGuaranteeView } from "@/lib/rental-payment-groups";
import { GuaranteeStatusBadge } from "@/components/rentals/guarantee-status-badge";

export function PaymentsSection({
  hasContract,
  hasRealPaid,
  totalRef,
  paidSoFar,
  balance,
  fromWeb = true,
  extras = null,
  discount = null,
  currency = "ars",
  guarantees = [],
  agreedGuarantee = null,
}: {
  /** Garantías cargadas en Caja para esta reserva (`rentalGuaranteeViews`). */
  guarantees?: RentalGuaranteeView[];
  /** Garantía anotada en la entrega sin movimiento en Caja. */
  agreedGuarantee?: AgreedGuarantee | null;
  /** Moneda de los importes (v277: reserva en dólares). */
  currency?: Currency;
  hasContract: boolean;
  hasRealPaid: boolean;
  totalRef: number | null;
  paidSoFar: number | null;
  balance: number | null;
  /** Reserva de VikRentCar: el total de referencia es el de la orden. */
  fromWeb?: boolean;
  /** Extras de la reserva (accesorios y mejora de seguro), si hay. */
  extras?: string | null;
  /** Descuento acordado (v248), ya restado del total. */
  discount?: AgreedDiscount | null;
}) {
  const refLabel = fromWeb ? " (ref. VikRentCar)" : " de la reserva";
  const fmt = (n: number) => formatMoney(n, currency);
  return (
    <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
      {extras ? <Row label="Extras" value={extras} /> : null}
      {discount ? <Row label={agreedDiscountLabel(discount)} value={`−${fmt(discount.amount)}`} /> : null}
      <Row label={hasContract ? "Total" : `Total${refLabel}`} value={totalRef != null ? fmt(totalRef) : null} />
      <Row label={hasRealPaid || !fromWeb ? "Pagado" : "Pagado (VikRentCar)"} value={paidSoFar != null ? fmt(paidSoFar) : null} />
      <Row label="Saldo" value={balance != null ? fmt(balance) : null} />
      {currency === "usd" ? <Row label="Moneda" value="Dólares" /> : null}
      {guarantees.map((g) => (
        <Row
          key={g.id}
          label="Garantía"
          value={
            <span className="flex flex-col items-end gap-1">
              <span>
                {formatMoney(g.amount, g.currency)} · {g.accountName}
              </span>
              <GuaranteeStatusBadge status={g.status} />
              {g.status === "partial" && (
                <span className="text-xs font-normal text-foreground/60">
                  Devuelto {formatMoney(g.returnedAmount, g.currency)} · cobrado {formatMoney(g.chargedAmount, g.currency)}
                </span>
              )}
            </span>
          }
        />
      ))}
      {guarantees.length === 0 && agreedGuarantee ? (
        <Row
          label="Garantía"
          value={[
            agreedGuarantee.amount != null ? fmt(agreedGuarantee.amount) : null,
            agreedGuarantee.form,
            "sin cargar en Caja",
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      ) : null}
    </div>
  );
}
