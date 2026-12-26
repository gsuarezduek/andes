"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { shake } from "@/lib/client/attention";
import Link from "next/link";
import type { PaymentMethodOwnership } from "@prisma/client";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";
import { DateField, TextField, TextareaField, SelectField } from "@/components/ui/fields";
import { RentalPicker, type RentalPickerSelection } from "@/components/cash/rental-picker";
import { FixedAccountField } from "@/components/cash/fixed-account-field";
import { PaymentMethodPicker } from "@/components/cash/payment-method-picker";
import { MovementDetailModal } from "@/components/cash/movement-row";
import { createCashMovement } from "@/app/(app)/caja/actions";
import { createCheckInstallmentsAction } from "@/app/(app)/caja/check-actions";
import { CheckPaymentFields, checkFieldsError, type CheckMode, type CheckRowDraft } from "@/components/cash/check-payment-fields";
import { useCashViewer } from "@/components/cash/cash-viewer-context";
import type { CashMovementRow, RentalPickerOption, RoomBookingPickerOption } from "@/lib/cash";
import type { FrequentAccounts } from "@/lib/cash-frequent-accounts";
import type { Currency } from "@/lib/currency";
import { formatDateInput } from "@/lib/datetime";
import { resolveMovementDate } from "@/lib/cash-movement-date";
import { formatMoney } from "@/lib/contract";
import { parseDecimal } from "@/lib/number-input";
import { amountCanonicalToDisplay, amountDisplayToCanonical } from "@/lib/money-input";
import { keyToDate } from "@/lib/rooms/dates";
import {
  OptionalDiscountCheckbox,
  PaymentRateAndTotal,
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
/** `isCommission` (v184): categoría de comisiones, prende «Sin comisión» al elegirla. */
type ExpenseCategoryOption = { id: string; name: string; isCommission?: boolean };
type Mode = "income" | "expense";
const DISCARD_BAR_ID = "cash-movement-discard";

/**
 * Alta de un ingreso o un egreso, en una ventana (v213). El botón que la abre
 * elige el tipo inicial, pero se puede cambiar arriba sin cerrar.
 *
 * Orden pensado para el celular: en un ingreso, la reserva primero (completa
 * el detalle); después el monto grande, la cuenta (chips con las más usadas)
 * y el detalle. Lo poco frecuente (otra fecha, garantía, factura, destino,
 * cheque diferido, sin comisión) son chips: su explicación aparece solo al
 * prenderlos. Se envía con `onSubmit` + transición, no con `<form action>`:
 * así un error del servidor no borra lo tipeado.
 *
 * En un egreso hay dos cuentas: Origen (de dónde sale la plata, obligatoria)
 * y Destino (cuenta ajena a la que se le pagó, opcional). Un ingreso con una
 * reserva de auto vinculada (v212) se carga como pago de la reserva, igual
 * que «Agregar pago»: cancela del saldo, aplica el % de la cuenta y, si la
 * cuenta lo ofrece, la casilla del descuento opcional precarga el saldo.
 */
export function CashMovementForm({
  mode: initialMode,
  onCancel,
  paymentMethods,
  rentalOptions,
  roomBookingOptions,
  expenseCategories,
  accountIds,
  checkOnly = false,
  defaultAccountId,
  usdRate = null,
  frequentAccountIds,
}: {
  mode: Mode;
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
  /** Solo cheques diferidos (v209, página Cheques): egreso fijo, que arranca como cheque. */
  checkOnly?: boolean;
  /** Cuenta preelegida (no fija): la del filtro de la página de Cheques. */
  defaultAccountId?: string;
  /** Valor de referencia del USD: precarga la cotización de un pago de reserva en dólares. */
  usdRate?: number | null;
  /** Chips de un toque con las cuentas más usadas por tipo (`getFrequentAccountIds`). */
  frequentAccountIds?: FrequentAccounts;
}) {
  const fixedAccounts = accountIds
    ? accountIds.flatMap((id) => paymentMethods.filter((m) => m.id === id))
    : null;
  const defaultPaymentMethodId =
    fixedAccounts?.[0]?.id ?? paymentMethods.find((m) => m.id === defaultAccountId)?.id ?? "";
  const { canApprove } = useCashViewer();
  const [todayKey] = useState(() => formatDateInput(new Date()));

  const [mode, setMode] = useState<Mode>(checkOnly ? "expense" : initialMode);
  const [description, setDescription] = useState("");
  // Último detalle completado solo (desde la reserva): si el empleado no lo
  // tocó, se actualiza al cambiar la reserva o la casilla de garantía.
  const [autoDescription, setAutoDescription] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState(defaultPaymentMethodId);
  const [pickingOtherAccount, setPickingOtherAccount] = useState(false);
  const [methodNote, setMethodNote] = useState("");
  // Monto (canónico, «150000.5») y moneda: compartidos entre un ingreso suelto
  // y un pago de reserva (v212), así sobreviven al cambiar de uno al otro.
  const [amountState, setAmountState] = useState<PaymentAmountState>(() => emptyPaymentAmount(usdRate));
  const currency = amountState.currency;
  // Reserva vinculada: de auto (`rentalId`, pasa a ser pago de la reserva) o de habitación.
  const [selection, setSelection] = useState<RentalPickerSelection | null>(null);
  const [rentalPickerKey, setRentalPickerKey] = useState(0);
  const [applyDiscount, setApplyDiscount] = useState(false);
  // Chips de opciones.
  const [showDate, setShowDate] = useState(false);
  const [date, setDate] = useState(todayKey);
  const [isGuarantee, setIsGuarantee] = useState(false);
  const [needsInvoice, setNeedsInvoice] = useState(false);
  const [invoicingName, setInvoicingName] = useState("");
  const [invoicingCuit, setInvoicingCuit] = useState("");
  const [showRecipient, setShowRecipient] = useState(false);
  const [recipientPaymentMethodId, setRecipientPaymentMethodId] = useState("");
  const [recipientNote, setRecipientNote] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [skipCommission, setSkipCommission] = useState(false);
  // Pagado con cheque diferido (v205), solo en un egreso: la fecha pasa a ser
  // la de emisión y se suma la de cobro (o varios cheques, en cuotas).
  const [isCheck, setIsCheck] = useState(checkOnly);
  const [checkMode, setCheckMode] = useState<CheckMode>("single");
  const [checkNumber, setCheckNumber] = useState("");
  const [debitDate, setDebitDate] = useState("");
  const [checkRows, setCheckRows] = useState<CheckRowDraft[]>([]);

  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState<{ row: CashMovementRow | null; checks: number | null } | null>(null);
  // Cerrar con algo cargado pide confirmar en una franja arriba del form
  // (antes `window.confirm`, que en el celular se acepta sin querer, v287).
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const income = mode === "income";
  const batch = isCheck && checkMode === "batch";
  const checkError = isCheck ? checkFieldsError(checkMode, date, debitDate, checkRows) : null;
  // Misma regla que el servidor, acá para mostrar el motivo antes de enviar.
  const dateCheck = resolveMovementDate(date);
  const selectedMethod = paymentMethods.find((m) => m.id === paymentMethodId);
  const selectedRecipient = paymentMethods.find((m) => m.id === recipientPaymentMethodId);
  const linkedRental =
    income && selection?.kind === "rental" ? rentalOptions.find((r) => r.id === selection.id) : undefined;
  const rentalPayment = linkedRental != null;
  const discountOn = rentalPayment && applyDiscount && !isGuarantee;
  const amountNumber = parseDecimal(amountState.amount) ?? 0;

  const thirdPartyMethods = paymentMethods.filter((m) => m.ownership !== "own");
  // Un cheque sale de una cuenta propia (el banco que lo debita).
  const originOptions = isCheck ? paymentMethods.filter((m) => m.ownership === "own") : paymentMethods;
  const chipAccounts = (frequentAccountIds?.[mode] ?? []).flatMap((id) => originOptions.filter((m) => m.id === id));
  const selectedIsChip = chipAccounts.some((m) => m.id === paymentMethodId);
  const showAccountPicker = chipAccounts.length === 0 || pickingOtherAccount || (paymentMethodId !== "" && !selectedIsChip);

  const dirty = description.trim() !== "" || amountState.amount !== "" || selection != null;
  const canSubmit =
    !pending &&
    paymentMethodId !== "" &&
    description.trim() !== "" &&
    dateCheck.ok &&
    checkError == null &&
    (batch || (rentalPayment ? isPaymentAmountReady(amountState) : amountNumber > 0)) &&
    (!selectedMethod?.requiresNote || methodNote.trim() !== "") &&
    (!selectedRecipient?.requiresNote || recipientNote.trim() !== "") &&
    (!needsInvoice || (invoicingName.trim() !== "" && invoicingCuit.trim() !== ""));

  function updateDescriptionFrom(next: RentalPickerSelection | null, guarantee: boolean) {
    const auto = next ? describeSelection(next, guarantee, rentalOptions, roomBookingOptions) : "";
    if (description.trim() === "" || description === autoDescription) setDescription(auto);
    setAutoDescription(auto);
  }

  function changeMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setError(undefined);
    // Lo propio de cada tipo vuelve a cero; monto, cuenta y detalle tipeado quedan.
    setSelection(null);
    setRentalPickerKey((k) => k + 1);
    if (description === autoDescription) setDescription("");
    setAutoDescription("");
    setApplyDiscount(false);
    setIsGuarantee(false);
    setNeedsInvoice(false);
    setShowRecipient(false);
    setRecipientPaymentMethodId("");
    setCategoryId("");
    setSkipCommission(false);
    setIsCheck(false);
  }

  function selectMethod(id: string) {
    setPaymentMethodId(id);
    setApplyDiscount(false);
    setPickingOtherAccount(false);
  }

  function selectReservation(next: RentalPickerSelection | null) {
    setSelection(next);
    setApplyDiscount(false);
    updateDescriptionFrom(next, isGuarantee);
  }

  function toggleGuarantee() {
    const next = !isGuarantee;
    setIsGuarantee(next);
    updateDescriptionFrom(selection, next);
  }

  function toggleDiscount(checked: boolean) {
    setApplyDiscount(checked);
    const prefill = checked ? discountPrefill(amountState, linkedRental?.balance) : null;
    if (prefill) setAmountState(prefill);
  }

  function toggleCheck() {
    const next = !isCheck;
    setIsCheck(next);
    if (next && selectedMethod && selectedMethod.ownership !== "own") setPaymentMethodId(defaultPaymentMethodId);
  }

  function toggleDate() {
    // Al apagarlo vuelve a hoy: el chip apagado tiene que decir la verdad.
    if (showDate) setDate(todayKey);
    setShowDate(!showDate);
  }

  function toggleRecipient() {
    if (showRecipient) {
      setRecipientPaymentMethodId("");
      setRecipientNote("");
    }
    setShowRecipient(!showRecipient);
  }

  function close() {
    if (dirty && !saved) {
      if (confirmDiscard) {
        const bar = document.getElementById(DISCARD_BAR_ID);
        if (bar) shake(bar);
      }
      return setConfirmDiscard(true);
    }
    onCancel();
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSubmit) return;
    // Los buscadores (cuenta, destino, reserva) y los campos de cheque mandan
    // sus propios inputs ocultos; lo demás se arma acá desde el estado.
    const formData = new FormData(e.currentTarget);
    formData.set("paymentMethodId", paymentMethodId);
    formData.set("recipientPaymentMethodId", recipientPaymentMethodId);
    formData.set("description", description.trim());
    formData.set("amount", amountState.amount);
    formData.set("currency", currency);
    formData.set("date", date);
    if (selectedMethod?.requiresNote) formData.set("paymentMethodNote", methodNote.trim());
    if (selectedRecipient?.requiresNote) formData.set("recipientPaymentMethodNote", recipientNote.trim());
    if (categoryId) formData.set("categoryId", categoryId);
    if (skipCommission) formData.set("skipCommission", "on");
    if (isGuarantee) formData.set("isGuarantee", "on");
    if (isCheck) formData.set("isCheck", "on");
    if (needsInvoice) {
      formData.set("needsInvoice", "on");
      formData.set("invoicingName", invoicingName.trim());
      formData.set("invoicingCuit", invoicingCuit.trim());
    }
    setError(undefined);

    if (batch) {
      formData.set(
        "checks",
        JSON.stringify(checkRows.map((r) => ({ number: r.number.trim() || undefined, amount: r.amount, debitDateKey: r.debitDateKey }))),
      );
      startTransition(async () => {
        const result = await createCheckInstallmentsAction(formData);
        if (result.error) setError(result.error);
        else setSaved({ row: null, checks: result.count ?? 0 });
      });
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
    startTransition(async () => {
      const result = await createCashMovement(mode, formData);
      if (result.error) setError(result.error);
      else setSaved({ row: result.row ?? null, checks: null });
    });
  }

  // Formulario en blanco para cargar otro del mismo tipo.
  function addAnother() {
    setSaved(null);
    setDetailOpen(false);
    setDescription("");
    setAutoDescription("");
    setPaymentMethodId(defaultPaymentMethodId);
    setPickingOtherAccount(false);
    setMethodNote("");
    setAmountState(emptyPaymentAmount(usdRate));
    setSelection(null);
    setRentalPickerKey((k) => k + 1);
    setApplyDiscount(false);
    setShowDate(false);
    setDate(todayKey);
    setIsGuarantee(false);
    setNeedsInvoice(false);
    setInvoicingName("");
    setInvoicingCuit("");
    setShowRecipient(false);
    setRecipientPaymentMethodId("");
    setRecipientNote("");
    setCategoryId("");
    setSkipCommission(false);
    setIsCheck(checkOnly);
    setCheckMode("single");
    setCheckNumber("");
    setDebitDate("");
    setCheckRows([]);
    setError(undefined);
  }

  const title = checkOnly ? "Nuevo cheque diferido" : "Nuevo movimiento";
  const submitLabel = pending
    ? "Guardando…"
    : income
      ? "Agregar ingreso"
      : batch
        ? checkRows.length
          ? `Agregar ${checkRows.length} cheques`
          : "Agregar cheques"
        : checkOnly || isCheck
          ? "Agregar cheque"
          : "Agregar egreso";

  if (saved) {
    const noun = saved.checks != null ? null : checkOnly ? "Cheque" : income ? "Ingreso" : "Egreso";
    return (
      <>
        <Modal open={!detailOpen} onClose={onCancel} title={title} className="max-w-lg">
          <div className="flex flex-col gap-3">
            <p
              role="status"
              className="flex items-start gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400"
            >
              <CheckIcon className="mt-0.5 size-4 shrink-0" draw />
              {saved.checks != null
                ? `${saved.checks} cheques agregados. Cada uno resta del saldo en su fecha de cobro.`
                : `${noun} agregado correctamente.`}
            </p>
            <div className="flex gap-2">
              {saved.row ? (
                <Button type="button" variant="secondary" className="flex-1" onClick={() => setDetailOpen(true)}>
                  Ver {income ? "ingreso" : "pago"}
                </Button>
              ) : saved.checks != null && canApprove && !checkOnly ? (
                <Link
                  href="/caja/cheques"
                  className="flex h-11 flex-1 items-center justify-center rounded-lg border border-foreground/15 text-sm font-medium"
                >
                  Ver cheques pendientes
                </Link>
              ) : null}
              <Button type="button" className="flex-1" onClick={addAnother}>
                Cargar otro
              </Button>
            </div>
            <button type="button" onClick={onCancel} className="self-start py-1 text-sm text-foreground/60">
              Cerrar
            </button>
          </div>
        </Modal>
        {saved.row && (
          <MovementDetailModal
            movement={saved.row}
            tone={income ? "emerald" : "red"}
            paymentMethods={paymentMethods}
            expenseCategories={expenseCategories}
            open={detailOpen}
            onClose={() => setDetailOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <Modal open onClose={close} title={title} className="max-w-lg">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {confirmDiscard && (
          <div
            id={DISCARD_BAR_ID}
            role="alertdialog"
            aria-label="Descartar el movimiento"
            className="sticky top-0 z-10 flex flex-col gap-2 rounded-lg border border-red-500/30 bg-background p-3 shadow-md"
          >
            <p className="text-sm font-medium">¿Descartar este movimiento? Lo cargado se pierde.</p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" autoFocus onClick={() => setConfirmDiscard(false)}>
                Seguir
              </Button>
              <Button type="button" variant="danger" className="flex-1" onClick={onCancel}>
                Descartar
              </Button>
            </div>
          </div>
        )}
        {!checkOnly && (
          <div role="group" aria-label="Tipo de movimiento" className="grid grid-cols-2 rounded-xl bg-foreground/5 p-1">
            {(["income", "expense"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => changeMode(m)}
                className={`h-10 rounded-lg text-sm font-semibold transition-colors ${
                  mode === m
                    ? m === "income"
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-red-600 text-white shadow-sm"
                    : "text-foreground/60"
                }`}
              >
                {m === "income" ? "Ingreso" : "Egreso"}
              </button>
            ))}
          </div>
        )}

        {income && (
          <div className="flex flex-col gap-1">
            <RentalPicker
              key={rentalPickerKey}
              options={rentalOptions}
              roomBookingOptions={roomBookingOptions}
              onSelect={selectReservation}
            />
            {linkedRental && (
              <p className="text-xs text-foreground/60">
                Se carga como pago de la reserva: descuenta del saldo
                {linkedRental.balance != null && linkedRental.balance > 0
                  ? ` (pendiente: ${formatMoney(linkedRental.balance, "ars")})`
                  : ""}
                .
              </p>
            )}
          </div>
        )}

        {batch ? (
          <p className="text-sm text-foreground/60">Monto: el de cada cheque, más abajo.</p>
        ) : (
          <AmountField
            label={discountOn ? "Importe que cancela del saldo" : "Monto"}
            value={amountState.amount}
            onChange={(amount) => setAmountState((s) => ({ ...s, amount }))}
            currency={currency}
            onCurrencyChange={(next) => setAmountState((s) => ({ ...s, currency: next }))}
          />
        )}
        {rentalPayment && (
          <PaymentRateAndTotal
            idPrefix="cash_rental_payment"
            value={amountState}
            onChange={setAmountState}
            adjustmentPercent={effectiveAdjustmentPercent(selectedMethod, discountOn)}
          />
        )}

        <div className="flex flex-col gap-2">
          {fixedAccounts ? (
            <FixedAccountField
              id="paymentMethodId"
              label={income ? "Cuenta" : "Origen"}
              options={fixedAccounts}
              value={paymentMethodId}
              onChange={selectMethod}
            />
          ) : (
            <>
              {chipAccounts.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-foreground/80">{income ? "Medio de pago" : "Origen"}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {chipAccounts.map((m) => (
                      <Chip key={m.id} on={paymentMethodId === m.id} onClick={() => selectMethod(m.id)}>
                        {m.name}
                      </Chip>
                    ))}
                    {!showAccountPicker && (
                      <Chip on={false} onClick={() => setPickingOtherAccount(true)}>
                        Otra…
                      </Chip>
                    )}
                  </div>
                </div>
              )}
              {showAccountPicker && (
                <PaymentMethodPicker
                  id="paymentMethodId"
                  label={chipAccounts.length > 0 ? "Otra cuenta" : income ? "Medio de pago" : "Origen"}
                  hint={isCheck ? "La cuenta del banco que debita el cheque" : undefined}
                  options={originOptions}
                  value={selectedIsChip ? "" : paymentMethodId}
                  onChange={selectMethod}
                  placeholder={income ? "Buscar medio de pago…" : "Elegí de dónde sale la plata"}
                />
              )}
            </>
          )}
          {selectedMethod?.requiresNote && (
            <TextField
              id="paymentMethodNoteInput"
              label="¿A dónde fue?"
              hint="Obligatorio para este medio de pago"
              value={methodNote}
              onChange={(e) => setMethodNote(e.target.value)}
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
        </div>

        <TextareaField
          id="descriptionInput"
          label="Detalle"
          rows={2}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={income ? "Ej: seña reserva Juan Pérez" : "Ej: lavado del Cronos"}
        />

        {!income && expenseCategories.length > 0 && (
          <SelectField
            id="categoryInput"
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

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5" aria-label="Opciones">
            <Chip on={showDate || date !== todayKey} onClick={toggleDate}>
              {date === todayKey ? (isCheck ? "Emisión: hoy" : "Fecha: hoy") : `${isCheck ? "Emisión" : "Fecha"}: ${shortDate(date)}`}
            </Chip>
            {income ? (
              <>
                <Chip on={isGuarantee} onClick={toggleGuarantee}>
                  Garantía
                </Chip>
                <Chip on={needsInvoice} onClick={() => setNeedsInvoice(!needsInvoice)}>
                  Pidió factura
                </Chip>
              </>
            ) : (
              <>
                <Chip on={showRecipient} onClick={toggleRecipient}>
                  Destino
                </Chip>
                {!checkOnly && (
                  <Chip on={isCheck} onClick={toggleCheck}>
                    Cheque diferido
                  </Chip>
                )}
                <Chip on={skipCommission} onClick={() => setSkipCommission(!skipCommission)}>
                  Sin comisión
                </Chip>
              </>
            )}
          </div>

          {showDate && (
            <OptionPanel>
              <DateField
                id="movementDate"
                label={isCheck ? "Fecha de emisión" : "Fecha"}
                hint={isCheck ? "La del gasto (Reportes). El saldo usa la de cobro." : "El día en que pasó, si no fue hoy."}
                error={dateCheck.ok ? undefined : dateCheck.error}
                value={date}
                onChange={setDate}
              />
            </OptionPanel>
          )}
          {income && isGuarantee && (
            <OptionPanel>
              <p className="text-xs text-foreground/60">
                No es un cobro todavía: queda en Garantías para devolverla o cobrarla después.
              </p>
            </OptionPanel>
          )}
          {income && needsInvoice && (
            <OptionPanel>
              <p className="text-xs text-foreground/60">Queda en Facturación, a nombre del cliente.</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <TextField
                  id="invoicingNameInput"
                  label="Nombre y apellido o razón social"
                  value={invoicingName}
                  onChange={(e) => setInvoicingName(e.target.value)}
                />
                <TextField
                  id="invoicingCuitInput"
                  label="CUIT"
                  placeholder="20-12345678-9"
                  inputMode="numeric"
                  value={invoicingCuit}
                  onChange={(e) => setInvoicingCuit(e.target.value)}
                />
              </div>
            </OptionPanel>
          )}
          {!income && showRecipient && (
            <OptionPanel>
              <PaymentMethodPicker
                id="recipientPaymentMethodId"
                label="Destino"
                hint="La cuenta ajena a la que se le pagó"
                options={thirdPartyMethods}
                value={recipientPaymentMethodId}
                onChange={setRecipientPaymentMethodId}
                placeholder="Buscar proveedor, asociado…"
              />
              {selectedRecipient?.requiresNote && (
                <TextField
                  id="recipientNoteInput"
                  label="¿A dónde fue? (destino)"
                  hint="Obligatorio para este destino"
                  value={recipientNote}
                  onChange={(e) => setRecipientNote(e.target.value)}
                />
              )}
            </OptionPanel>
          )}
          {!income && isCheck && (
            <OptionPanel>
              <p className="text-xs text-foreground/60">Resta del saldo de la cuenta recién en la fecha de cobro.</p>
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
            </OptionPanel>
          )}
          {!income && skipCommission && (
            <OptionPanel>
              <p className="flex items-center gap-1.5 text-xs text-foreground/60">
                Sin comisión del medio de pago.
                <HelpTip>Para comisiones que ya cobró la cuenta u otros débitos que no la llevan.</HelpTip>
              </p>
            </OptionPanel>
          )}
        </div>

        <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-col gap-2 border-t border-foreground/10 bg-background px-5 py-3">
          {error && (
            <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          {checkError && batch && checkRows.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">{checkError}</p>
          )}
          <Button type="submit" disabled={!canSubmit} className="h-12 w-full text-base">
            {submitLabel}
            {!pending && !batch && amountNumber > 0 ? ` · ${formatMoney(amountNumber, currency)}` : ""}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Detalle completado solo al elegir una reserva («Pago reserva Juan Pérez · #1234»). */
function describeSelection(
  selection: RentalPickerSelection,
  guarantee: boolean,
  rentalOptions: RentalPickerOption[],
  roomBookingOptions: RoomBookingPickerOption[],
): string {
  const prefix = guarantee ? "Garantía" : "Pago";
  if (selection.kind === "rental") {
    const r = rentalOptions.find((o) => o.id === selection.id);
    if (!r) return "";
    return `${prefix} reserva ${r.clientName}${r.bookingId ? ` · #${r.bookingId}` : ""}${r.plate ? ` · ${r.plate}` : ""}`;
  }
  const b = roomBookingOptions.find((o) => o.id === selection.id);
  return b ? `${prefix} estadía ${b.guestName} · ${b.roomName}` : "";
}

function shortDate(key: string): string {
  const d = keyToDate(key);
  return Number.isNaN(d.getTime())
    ? key
    : d.toLocaleDateString("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * Monto grande con separador de miles («150.000,50») y la moneda al lado.
 * `value` es canónico («150000.5»); el teclado del celular es el decimal.
 */
function AmountField({
  label,
  value,
  onChange,
  currency,
  onCurrencyChange,
}: {
  label: string;
  value: string;
  onChange: (canonical: string) => void;
  currency: Currency;
  onCurrencyChange: (currency: Currency) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="amountInput" className="text-sm font-medium text-foreground/80">
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xl text-foreground/40">
            {currency === "usd" ? "US$" : "$"}
          </span>
          <input
            id="amountInput"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amountCanonicalToDisplay(value)}
            onChange={(e) => onChange(amountDisplayToCanonical(e.target.value))}
            placeholder="0"
            className={`h-14 w-full rounded-xl border border-foreground/15 bg-transparent pr-3 text-2xl font-semibold tabular-nums outline-none placeholder:text-foreground/25 focus:border-foreground/40 ${
              currency === "usd" ? "pl-14" : "pl-8"
            }`}
          />
        </div>
        <div role="group" aria-label="Moneda" className="flex h-14 flex-col rounded-xl border border-foreground/15 p-0.5">
          {(["ars", "usd"] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={currency === c}
              onClick={() => onCurrencyChange(c)}
              className={`flex-1 rounded-lg px-3 text-xs font-semibold transition-colors ${
                currency === c ? "bg-foreground text-background" : "text-foreground/50"
              }`}
            >
              {c.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-10 items-center rounded-full border px-3.5 text-sm transition-colors ${
        on
          ? "border-foreground bg-foreground font-medium text-background"
          : "border-foreground/15 text-foreground/70 hover:bg-foreground/5"
      }`}
    >
      {children}
    </button>
  );
}

function OptionPanel({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 rounded-xl bg-foreground/[0.03] p-3">{children}</div>;
}
