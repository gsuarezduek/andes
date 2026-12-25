import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { ButtonLink } from "@/components/ui/button";
import { getCashDiscountAccount } from "@/lib/payment-discounts-server";
import { findMissedCashDiscountRentals } from "@/lib/cash-discount-fix-server";
import { MissedCashDiscountList } from "@/components/cash/missed-cash-discount-list";

export const metadata: Metadata = { title: "Descuento en efectivo sin marcar — Caja — Andes" };

/**
 * Reservas cuyo saldo pendiente es, en realidad, el descuento por pagar en
 * efectivo que no se marcó al cargar el pago (v200). Se corrigen de a una o
 * en lote; lo cobrado en Caja no cambia. Admin.
 */
export default async function MissedCashDiscountPage() {
  await requireAdmin();
  const account = await getCashDiscountAccount();
  const rentals = account ? await findMissedCashDiscountRentals(account) : [];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Descuento en efectivo sin marcar</h1>
          <HelpTip>
            Reservas con saldo pendiente que se cierra justo con el descuento por pagar en efectivo: el pago se cargó sin la
            casilla «Aplicar descuento». Al corregirlas, el pago pasa a cancelar el saldo y lo cobrado en Caja no cambia.
          </HelpTip>
        </div>
      </div>

      {!account ? (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold">Falta configurar el descuento</p>
          <p className="text-foreground/70">
            Ninguna cuenta tiene un «% de descuento opcional». Cargalo en la cuenta Efectivo (por ejemplo, 10) y volvé a esta
            pantalla.
          </p>
          <Link href="/settings/payment-methods" className="self-start font-medium underline">
            Ir a Configuración → Medios de pago
          </Link>
        </div>
      ) : (
        <MissedCashDiscountList
          accountName={account.name}
          percent={account.percent}
          rentals={rentals.map((r) => ({
            id: r.id,
            clientName: r.clientName,
            bookingId: r.bookingId,
            vehicleLabel: r.vehicleLabel,
            status: r.status,
            endAt: r.endAt.toISOString(),
            total: r.total,
            charged: r.plan.charged,
            nextAmount: r.plan.nextAmount,
            balance: r.plan.balanceBefore,
            currency: r.currency,
          }))}
        />
      )}

      <ButtonLink href="/caja" variant="secondary" className="self-start">
        Volver a Caja
      </ButtonLink>
    </div>
  );
}
