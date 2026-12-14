"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextField, TextareaField } from "@/components/ui/fields";
import { useCashViewer } from "@/components/cash/cash-viewer-context";
import { CurrencyToggle } from "@/components/cash/currency-toggle";
import { PaymentMethodPicker } from "@/components/cash/payment-method-picker";
import { MovementExplainer } from "@/components/cash/movement-explainer";
import { AccountReference } from "@/components/cash/account-reference";
import { createCashMovement } from "@/app/(app)/caja/actions";
import type { Currency } from "@/lib/currency";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean };

/**
 * Alta de un pago a una cuenta ajena puntual (proveedor o asociado) — es un
 * Egreso normal (mismo `createCashMovement`, Destino = una cuenta de esta
 * entidad), solo que el Destino ya viene acotado a las cuentas de esta
 * entidad (la principal + subcuentas, si tiene — ver `PaymentMethod.parentId`),
 * preseleccionada en la principal, así se sabe por cuál rail salió sin tener
 * que buscarla entre todas las cuentas. El formulario se reduce a Detalle +
 * Monto + Origen + Destino + Categoría (precargada con la de la cuenta —
 * `PaymentMethod.accountExpenseCategoryId` —, editable). Aparece en Caja/Movimientos y en el resumen de
 * esta cuenta (Proveedores/Asociados) igual que si se hubiera cargado desde
 * ahí. Tras guardar, `onSuccess` cierra el form de vuelta a los dos botones
 * para que se vea el total actualizado.
 */
export function ProviderPaymentForm({
  onCancel,
  onSuccess,
  account,
  destinoOptions,
  paymentMethods,
}: {
  onCancel: () => void;
  onSuccess?: () => void;
  account: { id: string; name: string; expenseCategoryId?: string | null };
  destinoOptions: {
    id: string;
    name: string;
    requiresNote?: boolean;
    parentId?: string | null;
    reference?: string | null;
  }[];
  paymentMethods: PaymentMethodOption[];
}) {
  const [originId, setOriginId] = useState("");
  const [destinoId, setDestinoId] = useState(account.id);
  const [currency, setCurrency] = useState<Currency>("ars");
  const { expenseCategories } = useCashViewer();
  // La de la cuenta solo si sigue activa (si no, el select no la tendría).
  const defaultCategoryId = expenseCategories.some((c) => c.id === account.expenseCategoryId)
    ? (account.expenseCategoryId ?? "")
    : "";
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const selectedOrigin = paymentMethods.find((m) => m.id === originId);
  const selectedDestino = destinoOptions.find((m) => m.id === destinoId);

  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  // Con `onSubmit` y no `<form action>`: un error del servidor (v213) se
  // muestra sin que React vacíe lo tipeado.
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setError(undefined);
    startTransition(async () => {
      const result = await createCashMovement("expense", formData);
      if (result.error) setError(result.error);
      else onSuccess?.();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
      {/* Con una sola cuenta posible (sin subcuentas) va fijo por hidden input;
          con varias, el picker de abajo ya manda su propio hidden input con
          este mismo name — no duplicar el campo. */}
      {destinoOptions.length <= 1 && (
        <input type="hidden" name="recipientPaymentMethodId" value={destinoId} />
      )}
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">Nuevo pago — {account.name}</h4>
        <button type="button" onClick={onCancel} className="text-xs text-foreground/50">
          Cancelar
        </button>
      </div>
      <MovementExplainer tone="payment">
        <strong>Pago desde la empresa:</strong> le pagamos a {account.name} con plata de una cuenta de la
        empresa (el <strong>Origen</strong>). Sale de la caja como <strong>egreso</strong> y baja lo que le
        debemos.
      </MovementExplainer>
      <TextareaField
        id="description"
        label="Detalle"
        required
        rows={2}
        placeholder="Ej: Pago service auto AB123CD"
      />
      <div className="grid grid-cols-[7fr_3fr] gap-2">
        <TextField id="amount" label="Monto" type="number" step="0.01" min="0" prefix="$" required />
        <CurrencyToggle value={currency} onChange={setCurrency} />
      </div>
      <PaymentMethodPicker
        id="paymentMethodId"
        label="Origen"
        options={paymentMethods}
        value={originId}
        onChange={setOriginId}
        placeholder="Elegí de dónde sale la plata"
        hint="Obligatorio para poder guardar."
      />
      {selectedOrigin?.requiresNote && (
        <TextField
          id="paymentMethodNote"
          label="¿A dónde fue? (origen)"
          hint="Obligatorio para este medio de pago"
          required
        />
      )}
      {destinoOptions.length > 1 && (
        <PaymentMethodPicker
          id="recipientPaymentMethodId"
          label="Destino"
          hint={`A cuál cuenta de ${account.name} le pagamos.`}
          options={destinoOptions}
          value={destinoId}
          onChange={setDestinoId}
        />
      )}
      {selectedDestino?.reference && (
        <AccountReference reference={selectedDestino.reference} title={`Datos para pagarle — ${selectedDestino.name}`} />
      )}
      {selectedDestino?.requiresNote && (
        <TextField
          id="recipientPaymentMethodNote"
          label="¿A dónde fue? (destino)"
          hint="Obligatorio para esta cuenta"
          required
        />
      )}
      {expenseCategories.length > 0 && (
        <SelectField
          id="categoryId"
          label="Categoría"
          hint={defaultCategoryId ? `La de ${account.name} — se puede cambiar.` : "Opcional"}
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">Sin categoría</option>
          {expenseCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <Button type="submit" disabled={pending || !originId} aria-busy={pending}>
        {pending ? "Guardando…" : "Agregar pago"}
      </Button>
    </form>
  );
}
