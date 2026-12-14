"use client";

import { useState } from "react";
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

  return (
    <>
      <div className="flex gap-3">
        <Button type="button" className="h-12 flex-1 text-base" onClick={() => setAction("income")}>
          + Ingreso
        </Button>
        <Button type="button" variant="secondary" className="h-12 flex-1 text-base" onClick={() => setAction("expense")}>
          + Egreso
        </Button>
      </div>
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
