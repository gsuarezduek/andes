"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TextField } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { PaymentMethodPicker } from "@/components/cash/payment-method-picker";
import {
  OptionalDiscountCheckbox,
  PaymentAmountFields,
  buildPayment,
  discountPrefill,
  effectiveAdjustmentPercent,
  emptyPaymentAmount,
  isPaymentAmountReady,
  type PaymentAmountState,
} from "@/components/cash/payment-amount-fields";
import { InvoiceRequirementFields, isInvoiceRequirementReady } from "@/components/cash/invoice-requirement-fields";
import { addRentalPayment } from "@/app/(app)/rentals/[id]/payment-actions";

type PaymentMethodOption = {
  id: string;
  name: string;
  adjustmentPercent?: number;
  optionalDiscountPercent?: number;
  reference?: string;
  requiresNote?: boolean;
  parentId?: string | null;
};

export type AddPaymentFormProps = {
  rentalId: string;
  /** Descuento acordado de la reserva (v248), para avisar en la casilla del descuento opcional. */
  agreedDiscount?: string | null;
  paymentMethods: PaymentMethodOption[];
  /** Saldo pendiente de la reserva, en pesos: se precarga al marcar el descuento opcional. */
  pendingBalance?: number | null;
  /** Valor de referencia del USD (Caja) — precarga la cotización de un pago en dólares. */
  usdRate?: number | null;
};

/**
 * «Agregar pago» (pestaña «Pagos» del ícono $ de la reserva, v277): un pago
 * suelto (ej. la seña, cuando el cliente pasa a dejarla antes de retirar el
 * auto) sin tener que iniciar la entrega. Mismo editor de medio de pago que
 * la entrega; guarda de una (no acumula una lista local) y queda tanto en el
 * historial de esta reserva como en Caja. Se monta de nuevo cada vez que se
 * abre la ventana, así arranca vacío.
 */
export function AddPaymentForm({
  rentalId,
  paymentMethods,
  usdRate = null,
  pendingBalance = null,
  agreedDiscount = null,
  onDone,
  onCancel,
}: AddPaymentFormProps & { onDone: () => void; onCancel: () => void }) {
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState<PaymentAmountState>(emptyPaymentAmount(usdRate));
  const [note, setNote] = useState("");
  const [isGuarantee, setIsGuarantee] = useState(false);
  const [applyDiscount, setApplyDiscount] = useState(false);
  const [needsInvoice, setNeedsInvoice] = useState(false);
  const [invoicingName, setInvoicingName] = useState("");
  const [invoicingCuit, setInvoicingCuit] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const router = useRouter();

  const selectedMethod = paymentMethods.find((m) => m.id === methodId);

  function selectMethod(id: string) {
    setMethodId(id);
    setApplyDiscount(false);
  }
  function toggleDiscount(checked: boolean) {
    setApplyDiscount(checked);
    const prefill = checked ? discountPrefill(amount, pendingBalance) : null;
    if (prefill) setAmount(prefill);
  }
  const discountOn = applyDiscount && !isGuarantee;

  function confirm() {
    if (!selectedMethod) return;
    const payment = buildPayment(selectedMethod, amount, {
      note,
      isGuarantee,
      needsInvoice,
      invoicingName,
      invoicingCuit,
      applyDiscount: discountOn,
    });
    if (!payment) return;
    setError(undefined);
    start(async () => {
      try {
        await addRentalPayment(rentalId, payment);
        onDone();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo guardar el pago.");
      }
    });
  }

  return (
    <div>
        <PaymentMethodPicker
          id="add_payment_method"
          label="Medio de pago"
          options={paymentMethods}
          value={methodId}
          onChange={selectMethod}
          placeholder="Buscar medio de pago…"
          formatOption={(m) =>
            `${m.name}${m.adjustmentPercent ? ` (${m.adjustmentPercent > 0 ? "+" : ""}${m.adjustmentPercent}%)` : ""}`
          }
        />
        {!isGuarantee && (
          <div className="mt-3">
            <OptionalDiscountCheckbox
              idPrefix="add_payment"
              percent={selectedMethod?.optionalDiscountPercent}
              checked={applyDiscount}
              onChange={toggleDiscount}
              agreedDiscount={agreedDiscount}
            />
          </div>
        )}
        <div className="mt-3">
          <PaymentAmountFields
            idPrefix="add_payment"
            value={amount}
            onChange={setAmount}
            adjustmentPercent={effectiveAdjustmentPercent(selectedMethod, discountOn)}
            amountLabel={discountOn ? "Importe que cancela del saldo" : undefined}
          />
        </div>
        {selectedMethod?.reference && (
          <p className="mt-2 whitespace-pre-wrap rounded-lg bg-foreground/5 p-2 text-xs text-foreground/70">{selectedMethod.reference}</p>
        )}
        {selectedMethod?.requiresNote && (
          <div className="mt-3">
            <TextField id="add_payment_note" label="¿A dónde fue?" hint="Obligatorio para este medio de pago" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
        <label className="mt-4 flex items-start gap-2 text-sm text-foreground/70">
          <input
            type="checkbox"
            checked={isGuarantee}
            onChange={(e) => setIsGuarantee(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-foreground/30"
          />
          <span>
            Es una garantía
            <span className="block text-xs text-foreground/50">
              Se devuelve, no cuenta como cobro del alquiler — se registra aparte en Caja → Garantías.
            </span>
          </span>
        </label>
        <div className="mt-4">
          <InvoiceRequirementFields
            idPrefix="add_payment"
            checked={needsInvoice}
            onCheckedChange={setNeedsInvoice}
            name={invoicingName}
            onNameChange={setInvoicingName}
            cuit={invoicingCuit}
            onCuitChange={setInvoicingCuit}
          />
        </div>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-5 flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            type="button"
            className="flex-1"
            disabled={
              pending ||
              !selectedMethod ||
              !isPaymentAmountReady(amount) ||
              (selectedMethod?.requiresNote && !note.trim()) ||
              !isInvoiceRequirementReady(needsInvoice, invoicingName, invoicingCuit)
            }
            onClick={confirm}
          >
            {pending ? "Guardando…" : "Agregar"}
          </Button>
        </div>
    </div>
  );
}
