import { Row } from "@/components/ui/row";
import { formatArs } from "@/lib/contract";
import { agreedDiscountLabel, type AgreedDiscount } from "@/lib/agreed-discount";

export function PaymentsSection({
  hasContract,
  hasRealPaid,
  totalRef,
  paidSoFar,
  balance,
  fromWeb = true,
  extras = null,
  discount = null,
}: {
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
  return (
    <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
      {extras ? <Row label="Extras" value={extras} /> : null}
      {discount ? <Row label={agreedDiscountLabel(discount)} value={`−${formatArs(discount.amount)}`} /> : null}
      <Row label={hasContract ? "Total" : `Total${refLabel}`} value={totalRef != null ? formatArs(totalRef) : null} />
      <Row label={hasRealPaid || !fromWeb ? "Pagado" : "Pagado (VikRentCar)"} value={paidSoFar != null ? formatArs(paidSoFar) : null} />
      <Row label="Saldo" value={balance != null ? formatArs(balance) : null} />
    </div>
  );
}
