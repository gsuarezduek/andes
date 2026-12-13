"use client";

import { useState } from "react";
import { DateField, TextField } from "@/components/ui/fields";
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { CHECK_INSTALLMENTS_MAX, debitDateFromKey, monthlyDebitKeys, resolveDebitDate } from "@/lib/deferred-check";

export type CheckMode = "single" | "batch";
export type CheckRowDraft = { number: string; amount: string; debitDateKey: string };

/** Por qué no se puede mandar todavía el bloque de cheques (null = listo). Misma regla que el servidor. */
export function checkFieldsError(
  mode: CheckMode,
  issueKey: string,
  debitDateKey: string,
  rows: CheckRowDraft[],
): string | null {
  const issue = debitDateFromKey(issueKey);
  if (mode === "single") {
    const r = resolveDebitDate(debitDateKey, issue);
    return r.ok ? null : r.error;
  }
  if (rows.length < 2) return "Armá al menos dos cheques.";
  for (const [i, row] of rows.entries()) {
    if (!(Number(row.amount) > 0)) return `Cheque ${i + 1}: falta el monto.`;
    const r = resolveDebitDate(row.debitDateKey, issue);
    if (!r.ok) return `Cheque ${i + 1}: ${r.error}`;
  }
  return null;
}

/**
 * «Pagado con cheque diferido» en «+ Egreso» (v205): un cheque (número
 * opcional y fecha de cobro estimada) o varios de una vez (cuotas, cada uno
 * con su número, monto y fecha de cobro). Controlado por `CashMovementForm`,
 * que manda los valores: en un solo cheque como campos del formulario, en
 * varios como JSON (`checks`).
 */
export function CheckPaymentFields({
  mode,
  onModeChange,
  checkNumber,
  onCheckNumberChange,
  debitDate,
  onDebitDateChange,
  rows,
  onRowsChange,
  issueKey,
  currency,
}: {
  mode: CheckMode;
  onModeChange: (mode: CheckMode) => void;
  checkNumber: string;
  onCheckNumberChange: (value: string) => void;
  debitDate: string;
  onDebitDateChange: (value: string) => void;
  rows: CheckRowDraft[];
  onRowsChange: (rows: CheckRowDraft[]) => void;
  issueKey: string;
  currency: Currency;
}) {
  const issue = debitDateFromKey(issueKey);
  const singleCheck = debitDate ? resolveDebitDate(debitDate, issue) : null;
  // Armado rápido de cuotas mensuales: cantidad, monto de cada una y primer cobro.
  const [count, setCount] = useState("");
  const [each, setEach] = useState("");
  const [first, setFirst] = useState("");
  const total = rows.reduce((sum, r) => sum + (Number(r.amount) > 0 ? Number(r.amount) : 0), 0);

  function build() {
    const n = Math.min(Math.max(Math.trunc(Number(count)), 2), CHECK_INSTALLMENTS_MAX);
    const keys = monthlyDebitKeys(first, n);
    if (keys.length === 0) return;
    onRowsChange(keys.map((key, i) => ({ number: rows[i]?.number ?? "", amount: each, debitDateKey: key })));
  }

  function updateRow(index: number, patch: Partial<CheckRowDraft>) {
    onRowsChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-foreground/10 bg-foreground/[0.03] p-3">
      <div className="flex h-10 rounded-lg border border-foreground/15 p-0.5 text-sm font-medium">
        {(
          [
            ["single", "Un cheque"],
            ["batch", "Varios (cuotas)"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => onModeChange(value)}
            aria-pressed={mode === value}
            className={`flex-1 rounded-md transition-colors ${
              mode === value ? "bg-foreground text-background" : "text-foreground/60"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "single" ? (
        <>
          <TextField
            id="checkNumber"
            label="N° de cheque"
            hint="Opcional"
            inputMode="numeric"
            value={checkNumber}
            onChange={(e) => onCheckNumberChange(e.target.value)}
          />
          <DateField
            id="debitDateField"
            label="Fecha de cobro estimada"
            hint="Cuando el banco lo debita. Hasta ese día no resta del saldo."
            error={singleCheck && !singleCheck.ok ? singleCheck.error : undefined}
            value={debitDate}
            onChange={onDebitDateChange}
          />
          <input type="hidden" name="debitDate" value={debitDate} />
        </>
      ) : (
        <>
          <p className="text-xs text-foreground/60">
            Un egreso por cheque, con el mismo detalle, cuenta y categoría. Armalos de una o cargalos uno por uno.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <TextField
              id="installmentCount"
              label="Cantidad"
              type="number"
              inputMode="numeric"
              min="2"
              max={CHECK_INSTALLMENTS_MAX}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
            <TextField
              id="installmentAmount"
              label="Monto de cada uno"
              type="number"
              step="0.01"
              min="0"
              prefix="$"
              value={each}
              onChange={(e) => setEach(e.target.value)}
            />
          </div>
          <DateField id="installmentFirst" label="Primer cobro" hint="Los demás, el mismo día de cada mes" value={first} onChange={setFirst} />
          <button
            type="button"
            onClick={build}
            disabled={!(Number(count) >= 2) || !first}
            className="h-10 rounded-lg border border-foreground/15 text-sm font-medium disabled:opacity-40"
          >
            Armar cheques
          </button>

          {rows.length > 0 && (
            <ol className="flex flex-col gap-2">
              {rows.map((row, i) => {
                const date = row.debitDateKey ? resolveDebitDate(row.debitDateKey, issue) : null;
                return (
                  <li key={i} className="flex flex-col gap-2 rounded-lg border border-foreground/10 bg-background p-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-foreground/60">
                      <span>
                        Cuota {i + 1}/{rows.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRowsChange(rows.filter((_, j) => j !== i))}
                        className="text-red-600"
                      >
                        Quitar
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <TextField
                        id={`checkRowNumber${i}`}
                        label="N° de cheque"
                        inputMode="numeric"
                        value={row.number}
                        onChange={(e) => updateRow(i, { number: e.target.value })}
                      />
                      <TextField
                        id={`checkRowAmount${i}`}
                        label="Monto"
                        type="number"
                        step="0.01"
                        min="0"
                        prefix="$"
                        value={row.amount}
                        onChange={(e) => updateRow(i, { amount: e.target.value })}
                      />
                    </div>
                    <DateField
                      // La key fuerza a remontar si «Armar cheques» cambia la fecha (el campo guarda los dígitos).
                      key={`${i}:${row.debitDateKey}`}
                      id={`checkRowDate${i}`}
                      label="Fecha de cobro"
                      error={date && !date.ok ? date.error : undefined}
                      value={row.debitDateKey}
                      onChange={(value) => updateRow(i, { debitDateKey: value })}
                    />
                  </li>
                );
              })}
            </ol>
          )}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={rows.length >= CHECK_INSTALLMENTS_MAX}
              onClick={() => onRowsChange([...rows, { number: "", amount: rows.at(-1)?.amount ?? "", debitDateKey: "" }])}
              className="text-sm font-medium text-foreground/70 underline disabled:opacity-40"
            >
              + Agregar cheque
            </button>
            {rows.length > 0 && (
              <span className="text-sm font-semibold">
                {rows.length} cheques · {formatMoney(total, currency)}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
