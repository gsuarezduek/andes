import Link from "next/link";

/** Aviso en Caja (admin): reservas con el descuento en efectivo sin marcar (v200). */
export function MissedCashDiscountBanner({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Link
      href="/caja/descuento-efectivo"
      className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 text-sm"
    >
      <span>
        <span className="font-semibold">
          {count === 1 ? "1 reserva" : `${count} reservas`} con el descuento en efectivo sin marcar
        </span>
        <span className="block text-xs text-foreground/60">Figuran con saldo pendiente, pero es el descuento. Revisar y corregir.</span>
      </span>
      <span aria-hidden className="shrink-0 font-semibold">→</span>
    </Link>
  );
}
