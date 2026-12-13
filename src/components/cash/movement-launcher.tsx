"use client";

import { useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { CashMovementForm } from "./cash-movement-form";
import type { RentalPickerOption, RoomBookingPickerOption } from "@/lib/cash";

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
 * Selector de qué movimiento cargar: Ingreso o Egreso, 50/50. La deuda con un
 * proveedor se carga desde su tarjeta en la pestaña Cuentas corrientes (ya
 * sabe a quién); la caja fuerte se mueve con "Mover entre cuentas"
 * (pestaña Saldos) — ninguna de las dos vive acá.
 */
export function MovementLauncher({
  paymentMethods,
  rentalOptions,
  roomBookingOptions,
  expenseCategories,
  usdRate = null,
}: {
  paymentMethods: PaymentMethodOption[];
  rentalOptions: RentalPickerOption[];
  roomBookingOptions: RoomBookingPickerOption[];
  expenseCategories: ExpenseCategoryOption[];
  /** Cotización de referencia: un ingreso con reserva en dólares la precarga (v212). */
  usdRate?: number | null;
}) {
  const [action, setAction] = useState<Action>(null);

  if (action === "income" || action === "expense") {
    return (
      <CashMovementForm
        mode={action}
        onCancel={() => setAction(null)}
        paymentMethods={paymentMethods}
        rentalOptions={rentalOptions}
        roomBookingOptions={roomBookingOptions}
        expenseCategories={expenseCategories}
        usdRate={usdRate}
      />
    );
  }

  return (
    <div className="flex gap-3">
      <Button type="button" className="flex-1" onClick={() => setAction("income")}>
        + Ingreso
      </Button>
      <Button type="button" variant="secondary" className="flex-1" onClick={() => setAction("expense")}>
        + Egreso
      </Button>
    </div>
  );
}
