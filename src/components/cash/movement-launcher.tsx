"use client";

import { useEffect, useRef, useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { CashMovementForm } from "./cash-movement-form";
import type { RentalPickerOption, RoomBookingPickerOption } from "@/lib/cash";
import type { FrequentAccounts } from "@/lib/cash-frequent-accounts";

type PaymentMethodOption = {
  id: string;
  name: string;
  requiresNote: boolean;
  ownership: PaymentMethodOwnership;
  adjustmentPercent?: number;
  optionalDiscountPercent?: number;
};
type ExpenseCategoryOption = { id: string; name: string; isCommission?: boolean };
type Action = "income" | "expense" | null;

/**
 * «+ Ingreso» / «+ Egreso», 50/50: abren el alta en una ventana (v213), con el
 * tipo ya elegido (se puede cambiar adentro). La deuda con un proveedor se
 * carga desde su tarjeta en Cuentas corrientes (ya sabe a quién); la caja
 * fuerte se mueve con «Mover entre cuentas».
 *
 * En el celular, cuando los dos botones quedan fuera de la pantalla (se bajó
 * por la lista), aparece un «+» flotante abajo a la derecha (v215): abre el
 * alta como ingreso y adentro se cambia a egreso si hace falta.
 */
export function MovementLauncher({
  paymentMethods,
  rentalOptions,
  roomBookingOptions,
  expenseCategories,
  usdRate = null,
  frequentAccountIds,
}: {
  paymentMethods: PaymentMethodOption[];
  rentalOptions: RentalPickerOption[];
  roomBookingOptions: RoomBookingPickerOption[];
  expenseCategories: ExpenseCategoryOption[];
  usdRate?: number | null;
  frequentAccountIds?: FrequentAccounts;
}) {
  const [action, setAction] = useState<Action>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);
  const [buttonsVisible, setButtonsVisible] = useState(true);

  useEffect(() => {
    const el = buttonsRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setButtonsVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={buttonsRef} className="flex gap-3">
        <Button type="button" className="h-12 flex-1 text-base" onClick={() => setAction("income")}>
          + Ingreso
        </Button>
        <Button type="button" variant="secondary" className="h-12 flex-1 text-base" onClick={() => setAction("expense")}>
          + Egreso
        </Button>
      </div>
      {!buttonsVisible && action === null && (
        <button
          type="button"
          aria-label="Nuevo movimiento"
          onClick={() => setAction("income")}
          className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-30 flex size-14 items-center justify-center rounded-full bg-foreground text-3xl font-light leading-none text-background shadow-lg md:hidden"
        >
          +
        </button>
      )}
      {action && (
        <CashMovementForm
          mode={action}
          onCancel={() => setAction(null)}
          usdRate={usdRate}
          paymentMethods={paymentMethods}
          rentalOptions={rentalOptions}
          roomBookingOptions={roomBookingOptions}
          expenseCategories={expenseCategories}
          frequentAccountIds={frequentAccountIds}
        />
      )}
    </>
  );
}
