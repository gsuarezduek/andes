"use client";

import { useState } from "react";
import Link from "next/link";
import type { PaymentMethodOwnership } from "@prisma/client";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { DateField, TextField, TextareaField, SelectField } from "@/components/ui/fields";
import { RentalPicker } from "@/components/cash/rental-picker";
import { CurrencyToggle } from "@/components/cash/currency-toggle";
import { FixedAccountField } from "@/components/cash/fixed-account-field";
import { PaymentMethodPicker } from "@/components/cash/payment-method-picker";
import { MovementDetailModal } from "@/components/cash/movement-row";
import { createCashMovement } from "@/app/(app)/caja/actions";
import { createCheckInstallmentsAction } from "@/app/(app)/caja/check-actions";
import { CheckPaymentFields, checkFieldsError, type CheckMode, type CheckRowDraft } from "@/components/cash/check-payment-fields";
import { useCashViewer } from "@/components/cash/cash-viewer-context";
import type { CashMovementRow, RentalPickerOption, RoomBookingPickerOption } from "@/lib/cash";
import type { Currency } from "@/lib/currency";
import { formatDateInput } from "@/lib/datetime";
import { resolveMovementDate } from "@/lib/cash-movement-date";
import { formatMoney } from "@/lib/contract";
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

type PaymentMethodOption = {
  id: string;
  name: string;
  requiresNote: boolean;
  ownership: PaymentMethodOwnership;
  /** Recargo/descuento fijo de la cuenta: se aplica en un pago de reserva (v212). */
  adjustmentPercent?: number;
  /** Descuento opcional (ej. 10% en efectivo, v145): casilla en un pago de reserva. */
  optionalDiscountPercent?: number;
};
/** `isCommission` (v184): categoría de comisiones, tilda «Sin comisión automática» al elegirla. */
type ExpenseCategoryOption = { id: string; name: string; isCommission?: boolean };

/**
 * Formulario de alta de un ingreso o un egreso. `mode` lo fija el botón que
 * lo abrió (ver MovementLauncher) — este componente ya no maneja ese estado.
 *
 * En un Egreso hay dos cuentas: Origen (de dónde sale la plata, cualquier
 * cuenta, obligatorio) y Destino (a quién se le paga, solo cuentas ajenas,
 * opcional). En un Ingreso sigue siendo un único "Medio de pago" con todas
 * las cuentas, como antes.
 *
 * Un Ingreso con una reserva de auto vinculada (v212) se carga como pago de
 * la reserva, igual que «Agregar pago»: el importe cancela del saldo, se
 * aplica el % de la cuenta y, si la cuenta lo ofrece, la casilla del
 * descuento opcional (10% en efectivo) precarga el saldo pendiente.
 */
export function CashMovementForm({
  mode,
  onCancel,
  paymentMethods,
  rentalOptions,
  roomBookingOptions,
  expenseCategories,
  accountIds,
  checkOnly = false,
  defaultAccountId,
  usdRate = null,
}: {
  mode: "income" | "expense";
  onCancel: () => void;
  paymentMethods: PaymentMethodOption[];
  rentalOptions: RentalPickerOption[];
  roomBookingOptions: RoomBookingPickerOption[];
  expenseCategories: ExpenseCategoryOption[];
  /**
   * Cuenta fija (página de una cuenta, `/caja/saldos/[id]`): la principal
   * primero y después sus subcuentas. Sin esto, se elige entre todas.
   */
  accountIds?: string[];
  /**
   * Solo cheques diferidos (v209, página Cheques): egreso que arranca como
   * cheque, sin la casilla para destildarlo.
   */
  checkOnly?: boolean;
  /** Cuenta preelegida (no fija): la del filtro de la página de Cheques. */
  defaultAccountId?: string;
  /** Valor de referencia del USD: precarga la cotización de un pago de reserva en dólares. */
  usdRate?: number | null;
}) {
  const fixedAccounts = accountIds
    ? accountIds.flatMap((id) => paymentMethods.filter((m) => m.id === id))
    : null;
  const defaultPaymentMethodId =
    fixedAccounts?.[0]?.id ?? paymentMethods.find((m) => m.id === defaultAccountId)?.id ?? "";
  const [paymentMethodId, setPaymentMethodId] = useState(defaultPaymentMethodId);
  const [recipientPaymentMethodId, setRecipientPaymentMethodId] = useState("");
  // Monto y moneda: controlados para que sobrevivan al cambiar entre un
  // ingreso suelto y un pago de reserva (v212).
  const [amountState, setAmountState] = useState<PaymentAmountState>(() => emptyPaymentAmount(usdRate));
  const currency = amountState.currency;
  const setCurrency = (next: Currency) => setAmountState((s) => ({ ...s, currency: next }));
  const [needsInvoice, setNeedsInvoice] = useState(false);
  const [invoicingName, setInvoicingName] = useState("");
  const [invoicingCuit, setInvoicingCuit] = useState("");
  const [isGuarantee, setIsGuarantee] = useState(false);
  const [methodNote, setMethodNote] = useState("");
  // Reserva de auto vinculada (v212): el ingreso pasa a ser un pago de la reserva.
  const [rentalId, setRentalId] = useState<string | null>(null);
  const [applyDiscount, setApplyDiscount] = useState(false);
  // Categoría y «Sin comisión automática» (v184): elegir una categoría de
  // comisiones tilda la casilla (se puede destildar a mano).
  const [categoryId, setCategoryId] = useState("");
  const [skipCommission, setSkipCommission] = useState(false);
  // Fecha del movimiento (v163): arranca en hoy; si se carga otro día, se elige
  // la fecha en que pasó. Controlado para que sobreviva a un error del submit.
  const [todayKey] = useState(() => formatDateInput(new Date()));
  const [date, setDate] = useState(todayKey);
  // Misma regla que el servidor, acá para mostrar el motivo: en producción
  // Next oculta el mensaje de un error tirado por la Server Action.
  const dateCheck = resolveMovementDate(date);
  // Pagado con cheque diferido (v205), solo en un egreso: la Fecha pasa a ser
  // la de emisión y se suma la de cobro (o varios cheques, en cuotas).
  const [isCheck, setIsCheck] = useState(checkOnly);
  const [checkMode, setCheckMode] = useState<CheckMode>("single");
  const [checkNumber, setCheckNumber] = useState("");
  const [debitDate, setDebitDate] = useState("");
  const [checkRows, setCheckRows] = useState<CheckRowDraft[]>([]);
  const batch = isCheck && checkMode === "batch";
  const checkError = isCheck ? checkFieldsError(checkMode, date, debitDate, checkRows) : null;
  const { canApprove } = useCashViewer();
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<CashMovementRow | null>(null);
  const [createdChecks, setCreatedChecks] = useState<number | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const selectedMethod = paymentMethods.find((m) => m.id === paymentMethodId);
  const linkedRental = mode === "income" && rentalId ? rentalOptions.find((r) => r.id === rentalId) : undefined;
  const rentalPayment = linkedRental != null;
  const discountOn = rentalPayment && applyDiscount && !isGuarantee;
  const selectedRecipient = paymentMethods.find((m) => m.id === recipientPaymentMethodId);

  const thirdPartyMethods = paymentMethods.filter((m) => m.ownership !== "own");
  // Un cheque sale de una cuenta propia (el banco que lo debita).
  const originOptions = isCheck ? paymentMethods.filter((m) => m.ownership === "own") : paymentMethods;

  function selectMethod(id: string) {
    setPaymentMethodId(id);
    setApplyDiscount(false);
  }
  function selectRental(id: string | null) {
    setRentalId(id);
    setApplyDiscount(false);
  }
  function toggleDiscount(checked: boolean) {
    setApplyDiscount(checked);
    const prefill = checked ? discountPrefill(amountState, linkedRental?.balance) : null;
    if (prefill) setAmountState(prefill);
  }

  function toggleCheck(next: boolean) {
    setIsCheck(next);
    if (next && selectedMethod && selectedMethod.ownership !== "own") setPaymentMethodId(defaultPaymentMethodId);
  }

  async function submit(formData: FormData) {
    setError(undefined);
    if (batch) {
      formData.set(
        "checks",
        JSON.stringify(checkRows.map((r) => ({ number: r.number.trim() || undefined, amount: r.amount, debitDateKey: r.debitDateKey }))),
      );
      const result = await createCheckInstallmentsAction(formData);
      if (result.error) setError(result.error);
      else setCreatedChecks(result.count ?? 0);
      return;
    }
    if (rentalPayment) {
      const payment = selectedMethod
        ? buildPayment(selectedMethod, amountState, {
            note: methodNote,
            isGuarantee,
            needsInvoice,
            invoicingName,
            invoicingCuit,
            applyDiscount: discountOn,
          })
        : null;
      if (!payment) {
        setError("Revisá el importe, el medio de pago y los datos de factura.");
        return;
      }
      formData.set("rentalPayment", JSON.stringify(payment));
    }
    try {
      const row = await createCashMovement(mode, formData);
      setCreated(row);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el movimiento.");
    }
  }

  // Volver a un formulario en blanco para cargar otro del mismo tipo — se
  // resetean los campos sin estado (detalle, monto, etc.) solo porque esta
  // rama reemplaza por completo la del éxito, montando un `<form>` nuevo.
  function addAnother() {
    setCreated(null);
    setDetailOpen(false);
    setPaymentMethodId(defaultPaymentMethodId);
    setRecipientPaymentMethodId("");
    setAmountState(emptyPaymentAmount(usdRate));
    setNeedsInvoice(false);
    setInvoicingName("");
    setInvoicingCuit("");
    setIsGuarantee(false);
    setMethodNote("");
    setRentalId(null);
    setApplyDiscount(false);
    setCategoryId("");
    setSkipCommission(false);
    setDate(todayKey);
    setIsCheck(checkOnly);
    setCheckMode("single");
    setCheckNumber("");
    setDebitDate("");
    setCheckRows([]);
    setCreatedChecks(null);
    setError(undefined);
  }

  if (createdChecks != null) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          {createdChecks} cheques agregados. Cada uno resta del saldo en su fecha de cobro.
        </p>
        <div className="flex gap-2">
          {canApprove && !checkOnly && (
            <Link
              href="/caja/cheques"
              className="flex h-11 flex-1 items-center justify-center rounded-lg border border-foreground/15 text-sm font-medium"
            >
              Ver cheques pendientes
            </Link>
          )}
          <Button type="button" className="flex-1" onClick={addAnother}>
            Agregar otro
          </Button>
        </div>
        <button type="button" onClick={onCancel} className="self-start text-xs text-foreground/50">
          Cerrar
        </button>
      </div>
    );
  }

  if (created) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          {checkOnly ? "Cheque" : mode === "income" ? "Ingreso" : "Egreso"} agregado correctamente.
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={() => setDetailOpen(true)}>
            Ver {mode === "income" ? "ingreso" : "pago"}
          </Button>
          <Button type="button" className="flex-1" onClick={addAnother}>
            Agregar otro
          </Button>
        </div>
        <button type="button" onClick={onCancel} className="self-start text-xs text-foreground/50">
          Cerrar
        </button>
        <MovementDetailModal
          movement={created}
          tone={mode === "income" ? "emerald" : "red"}
          paymentMethods={paymentMethods}
          expenseCategories={expenseCategories}
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
        />
      </div>
    );
  }

  return (
    <form action={submit} className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          {checkOnly ? "Nuevo cheque diferido" : mode === "income" ? "Nuevo ingreso" : "Nuevo egreso"}
        </h2>
        <button type="button" onClick={onCancel} className="text-xs text-foreground/50">
          Cancelar
        </button>
      </div>
      <TextareaField
        id="description"
        label="Detalle"
        required
        rows={2}
        placeholder="Ej: seña reserva Juan Pérez"
      />
      {mode === "income" && (
        <>
          <RentalPicker options={rentalOptions} roomBookingOptions={roomBookingOptions} onChange={selectRental} />
          {linkedRental && (
            <p className="-mt-1 text-xs text-foreground/60">
              Se carga como pago de la reserva: descuenta del saldo
              {linkedRental.balance != null && linkedRental.balance > 0
                ? ` (pendiente: ${formatMoney(linkedRental.balance, "ars")})`
                : ""}
              .
            </p>
          )}
        </>
      )}
      {rentalPayment ? (
        <PaymentAmountFields
          idPrefix="cash_rental_payment"
          value={amountState}
          onChange={setAmountState}
          adjustmentPercent={effectiveAdjustmentPercent(selectedMethod, discountOn)}
          amountLabel={discountOn ? "Importe que cancela del saldo" : "Monto"}
        />
      ) : (
        <div className="grid grid-cols-[7fr_3fr] gap-2">
          {batch ? (
            <p className="self-end pb-2 text-sm text-foreground/60">Monto: el de cada cheque, abajo.</p>
          ) : (
            <TextField
              id="amount"
              label="Monto"
              type="number"
              step="0.01"
              min="0"
              prefix="$"
              required
              value={amountState.amount}
              onChange={(e) => setAmountState((s) => ({ ...s, amount: e.target.value }))}
            />
          )}
          <CurrencyToggle value={currency} onChange={setCurrency} />
        </div>
      )}
      <DateField
        id="movementDate"
        label={isCheck ? "Fecha de emisión" : "Fecha"}
        hint={
          isCheck
            ? "La del gasto (Reportes). El saldo usa la de cobro."
            : date && date !== todayKey
              ? "Se carga con esta fecha, no la de hoy"
              : "Si pasó otro día, cambiala"
        }
        error={dateCheck.ok ? undefined : dateCheck.error}
        value={date}
        onChange={setDate}
      />
      <input type="hidden" name="date" value={date} />
      {mode === "expense" && (
        <>
          {checkOnly ? (
            <input type="hidden" name="isCheck" value="on" />
          ) : (
            <label className="flex items-start gap-2 text-sm text-foreground/70">
              <input
                type="checkbox"
                name="isCheck"
                checked={isCheck}
                onChange={(e) => toggleCheck(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-foreground/30"
              />
              <span>
                Pagado con cheque diferido
                <span className="block text-xs text-foreground/50">
                  Resta del saldo de la cuenta recién en la fecha de cobro. Hasta entonces queda pendiente de débito.
                </span>
              </span>
            </label>
          )}
          {isCheck && (
            <CheckPaymentFields
              mode={checkMode}
              onModeChange={setCheckMode}
              checkNumber={checkNumber}
              onCheckNumberChange={setCheckNumber}
              debitDate={debitDate}
              onDebitDateChange={setDebitDate}
              rows={checkRows}
              onRowsChange={setCheckRows}
              issueKey={date}
              currency={currency}
            />
          )}
        </>
      )}
      {fixedAccounts ? (
        <FixedAccountField
          id="paymentMethodId"
          label={mode === "expense" ? "Origen" : "Cuenta"}
          options={fixedAccounts}
          value={paymentMethodId}
          onChange={selectMethod}
        />
      ) : (
        <PaymentMethodPicker
          id="paymentMethodId"
          label={mode === "expense" ? "Origen" : "Medio de pago"}
          hint={isCheck ? "La cuenta del banco que debita el cheque" : undefined}
          options={originOptions}
          value={paymentMethodId}
          onChange={selectMethod}
          placeholder={mode === "expense" ? "Elegí de dónde sale la plata" : "Buscar medio de pago…"}
        />
      )}
      {rentalPayment && !isGuarantee && (
        <OptionalDiscountCheckbox
          idPrefix="cash_rental_payment"
          percent={selectedMethod?.optionalDiscountPercent}
          checked={applyDiscount}
          onChange={toggleDiscount}
        />
      )}
      {selectedMethod?.requiresNote && (
        <TextField
          id="paymentMethodNote"
          label="¿A dónde fue?"
          hint="Obligatorio para este medio de pago"
          required
          value={methodNote}
          onChange={(e) => setMethodNote(e.target.value)}
        />
      )}
      {mode === "expense" && (
        <>
          <PaymentMethodPicker
            id="recipientPaymentMethodId"
            label="Destino"
            hint="Opcional — cuenta ajena a la que se le pagó"
            options={thirdPartyMethods}
            value={recipientPaymentMethodId}
            onChange={setRecipientPaymentMethodId}
            placeholder="Sin destino específico — buscar…"
          />
          {selectedRecipient?.requiresNote && (
            <TextField
              id="recipientPaymentMethodNote"
              label="¿A dónde fue? (destino)"
              hint="Obligatorio para este destino"
              required
            />
          )}
          {expenseCategories.length > 0 && (
            <SelectField
              id="categoryId"
              label="Categoría"
              hint="Opcional"
              value={categoryId}
              onChange={(e) => {
                const next = e.target.value;
                setCategoryId(next);
                setSkipCommission(expenseCategories.some((c) => c.id === next && c.isCommission));
              }}
            >
              <option value="">Sin categoría</option>
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          )}
          <label className="flex items-start gap-2 text-sm text-foreground/70">
            <input
              type="checkbox"
              name="skipCommission"
              checked={skipCommission}
              onChange={(e) => setSkipCommission(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-foreground/30"
            />
            <span>
              Sin comisión automática
              <span className="block text-xs text-foreground/50">
                No se le suma la comisión del medio de pago. Para comisiones que ya cobró la cuenta u otros
                débitos que no la llevan.
              </span>
            </span>
          </label>
        </>
      )}
      {mode === "income" && (
        <>
          <label className="flex items-start gap-2 text-sm text-foreground/70">
            <input
              type="checkbox"
              name="isGuarantee"
              checked={isGuarantee}
              onChange={(e) => setIsGuarantee(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-foreground/30"
            />
            <span>
              Es una garantía
              <span className="block text-xs text-foreground/50">
                Se toma para devolver (o cobrar) después — no es un cobro real del negocio todavía. Se registra
                aparte, en la pestaña Garantías, con sus propios botones de Devolver/Cobrar.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-foreground/70">
            <input
              type="checkbox"
              name="needsInvoice"
              checked={needsInvoice}
              onChange={(e) => setNeedsInvoice(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-foreground/30"
            />
            <span>
              El cliente pidió factura
              <span className="block text-xs text-foreground/50">
                Queda en Caja → Facturación como pedido del cliente, a su nombre. Lo que entra a cuentas que
                facturan solas (Mercado Pago, tarjetas…) va igual, aunque no lo marques.
              </span>
            </span>
          </label>
          {needsInvoice && (
            <div className="grid grid-cols-1 gap-2 pl-6 sm:grid-cols-2">
              <TextField
                id="invoicingName"
                label="Nombre y Apellido o Razón Social"
                required
                value={invoicingName}
                onChange={(e) => setInvoicingName(e.target.value)}
              />
              <TextField
                id="invoicingCuit"
                label="CUIT"
                placeholder="20-12345678-9"
                required
                value={invoicingCuit}
                onChange={(e) => setInvoicingCuit(e.target.value)}
              />
            </div>
          )}
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {checkError && batch && checkRows.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{checkError}</p>}
      <SubmitButton
        pendingLabel="Guardando…"
        disabled={
          !paymentMethodId || !dateCheck.ok || checkError != null || (rentalPayment && !isPaymentAmountReady(amountState))
        }
      >
        {mode === "income" ? "Agregar ingreso" : batch ? (checkRows.length ? `Agregar ${checkRows.length} cheques` : "Agregar cheques") : checkOnly ? "Agregar cheque" : "Agregar egreso"}
      </SubmitButton>
    </form>
  );
}
