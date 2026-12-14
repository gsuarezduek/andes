"use client";

import { useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { CashMovementForm } from "./cash-movement-form";

type PaymentMethodOption = {
  id: string;
  name: string;
  requiresNote: boolean;
  ownership: PaymentMethodOwnership;
  parentId: string | null;
};

/**
 * "+ Cargar cheque" en la página de Cheques (v209): el mismo formulario de
 * "+ Egreso" con «Pagado con cheque diferido» fijo (uno o varios en cuotas).
 * Preelige la cuenta del filtro de la página, si hay una.
 */
export function CheckLauncher({
  paymentMethods,
  expenseCategories,
  defaultAccountId,
}: {
  paymentMethods: PaymentMethodOption[];
  expenseCategories: { id: string; name: string; isCommission?: boolean }[];
  defaultAccountId?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        + Cargar cheque
      </Button>
      {open && (
        <CashMovementForm
          mode="expense"
          checkOnly
          defaultAccountId={defaultAccountId}
          onCancel={() => setOpen(false)}
          paymentMethods={paymentMethods}
          rentalOptions={[]}
          roomBookingOptions={[]}
          expenseCategories={expenseCategories}
        />
      )}
    </>
  );
}
