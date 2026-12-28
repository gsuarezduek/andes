"use client";

import { useState } from "react";
import { AssociateIncomeForm } from "./associate-income-form";
import { ProviderPaymentForm } from "./provider-payment-form";
import { DebtMovementForm } from "./debt-movement-form";
import { OffsetMovementForm, type OffsetAccountOption } from "./offset-movement-form";
import type { AssociateBalance } from "@/lib/associates";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean } & OffsetAccountOption;

/**
 * Botones "+ Pago"/"+ Deuda"/"Compensar" + sus formularios (cuenta ya viene fija) —
 * compartido entre `AssociateCard` (lista) y la página individual
 * (`/caja/asociados/[id]`). Mismos tres botones que un proveedor: "+ Pago" primero
 * pregunta de dónde salió la plata — de una cuenta de la empresa (egreso,
 * `ProviderPaymentForm`) o de un cliente que le pagó directo (ingreso,
 * `AssociateIncomeForm`). Antes eran "+ Ingreso"/"+ Egreso" sueltos y se
 * cargaban al revés.
 */
export function AssociateQuickActions({
  associate,
  paymentMethods,
}: {
  associate: AssociateBalance;
  paymentMethods: PaymentMethodOption[];
}) {
  const [formOpen, setFormOpen] = useState<"none" | "payment" | "income" | "expense" | "debt" | "offset">("none");
  const cuentaOptions = [
    { id: associate.id, name: associate.name, requiresNote: associate.requiresNote, reference: associate.reference },
    ...associate.subaccounts.filter((s) => s.active).map((s) => ({ ...s, parentId: associate.id })),
  ];

  if (formOpen === "income") {
    return (
      <AssociateIncomeForm
        onCancel={() => setFormOpen("none")}
        onSuccess={() => setFormOpen("none")}
        account={associate}
        cuentaOptions={cuentaOptions}
      />
    );
  }
  if (formOpen === "expense") {
    return (
      <ProviderPaymentForm
        onCancel={() => setFormOpen("none")}
        onSuccess={() => setFormOpen("none")}
        account={associate}
        destinoOptions={cuentaOptions}
        paymentMethods={paymentMethods}
      />
    );
  }
  if (formOpen === "offset") {
    return (
      <OffsetMovementForm
        onCancel={() => setFormOpen("none")}
        onSuccess={() => setFormOpen("none")}
        account={associate}
        accounts={paymentMethods}
      />
    );
  }
  if (formOpen === "debt") {
    return (
      <DebtMovementForm
        onCancel={() => setFormOpen("none")}
        onSuccess={() => setFormOpen("none")}
        account={associate}
        ownership="associate"
      />
    );
  }
  if (formOpen === "payment") {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold">Nuevo pago — {associate.name}</h4>
          <button type="button" onClick={() => setFormOpen("none")} className="text-xs text-foreground/50">
            Cancelar
          </button>
        </div>
        <p className="text-sm font-medium">¿De dónde salió la plata?</p>
        <button
          type="button"
          onClick={() => setFormOpen("expense")}
          className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-left transition-colors hover:bg-sky-500/15"
        >
          <span className="block text-sm font-semibold text-sky-800 dark:text-sky-300">
            De una cuenta de la empresa
          </span>
          <span className="block text-xs text-sky-800/80 dark:text-sky-300/80">
            Le transferimos o le dimos efectivo nosotros. Es un egreso de la caja.
          </span>
        </button>
        <button
          type="button"
          onClick={() => setFormOpen("income")}
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-left transition-colors hover:bg-emerald-500/15"
        >
          <span className="block text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            Un cliente le pagó directo
          </span>
          <span className="block text-xs text-emerald-800/80 dark:text-emerald-300/80">
            El cliente le pagó a {associate.name} en vez de a la empresa. Es un ingreso de la caja.
          </span>
        </button>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={() => setFormOpen("payment")}
        className="flex-1 rounded-lg border border-foreground/15 px-2 py-1.5 text-xs font-medium text-foreground/70 transition-colors hover:bg-foreground/5"
      >
        + Pago
      </button>
      <button
        type="button"
        onClick={() => setFormOpen("debt")}
        className="flex-1 rounded-lg border border-foreground/15 px-2 py-1.5 text-xs font-medium text-foreground/70 transition-colors hover:bg-foreground/5"
      >
        + Deuda
      </button>
      <button
        type="button"
        onClick={() => setFormOpen("offset")}
        title="Pagarle a esta cuenta cargándole la deuda a otra, sin mover caja"
        className="flex-1 rounded-lg border border-foreground/15 px-2 py-1.5 text-xs font-medium text-foreground/70 transition-colors hover:bg-foreground/5"
      >
        Compensar
      </button>
    </div>
  );
}
