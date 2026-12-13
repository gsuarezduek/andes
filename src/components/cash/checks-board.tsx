"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { DateField, TextareaField } from "@/components/ui/fields";
import { formatMoney } from "@/lib/contract";
import { formatDate, formatDateInput } from "@/lib/datetime";
import { CURRENCIES, type CurrencyTotals } from "@/lib/currency";
import { CHECK_STATUS_LABELS, debitDateFromKey, resolveDebitDate, type CheckStatus } from "@/lib/deferred-check";
import type { CheckView } from "@/lib/deferred-checks-server";
import {
  changeCheckDebitDateAction,
  markCheckDebitedAction,
  voidCheckAction,
  type CheckActionResult,
} from "@/app/(app)/caja/check-actions";

export type CheckWeekView = {
  key: string;
  label: string;
  total: CurrencyTotals;
  /** La semana de hoy: se destaca. */
  current: boolean;
  checks: CheckView[];
};

type Action = "date" | "debited" | "void";

const ACTION_TITLES: Record<Action, string> = {
  date: "Cambiar fecha de cobro",
  debited: "Marcar como debitado",
  void: "Anular cheque",
};

/** Columnas en pantallas anchas; en el celular cada cheque es una tarjeta. */
const GRID = "md:grid md:grid-cols-[5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_7.5rem_5.5rem_5.5rem] md:items-center md:gap-3";

function totalsText(t: CurrencyTotals): string {
  return CURRENCIES.filter((c) => c === "ars" || t[c] !== 0)
    .map((c) => formatMoney(t[c], c))
    .join(" · ");
}

/**
 * Lista de cheques diferidos (v205) agrupada por semana de cobro, con el
 * total de cada semana, y las acciones de cada cheque: cambiar la fecha de
 * cobro, marcarlo debitado en la fecha real y anularlo. Lo que se hace queda
 * en el historial del movimiento.
 */
export function ChecksBoard({ weeks, status, todayKey }: { weeks: CheckWeekView[]; status: CheckStatus; todayKey: string }) {
  const [active, setActive] = useState<{ check: CheckView; action: Action } | null>(null);

  if (weeks.length === 0) {
    return (
      <p className="rounded-lg border border-foreground/10 px-3 py-6 text-center text-sm text-foreground/50">
        {status === "pending"
          ? "No hay cheques pendientes de débito. Cargalos con «+ Cargar cheque» o desde «+ Egreso» → «Pagado con cheque diferido»."
          : status === "debited"
            ? "Todavía no hay cheques debitados."
            : "No hay cheques anulados."}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className={`hidden px-3 text-xs font-medium text-foreground/50 ${GRID}`}>
        <span>N°</span>
        <span>Detalle</span>
        <span>Destinatario</span>
        <span>Cuenta</span>
        <span className="text-right">Monto</span>
        <span>Emisión</span>
        <span>Cobro</span>
      </div>
      {weeks.map((week) => (
        <section key={week.key} className="flex flex-col gap-2">
          <div
            className={`flex flex-wrap items-baseline justify-between gap-2 border-b pb-1 ${
              week.current ? "border-amber-500/60" : "border-foreground/10"
            }`}
          >
            <h2 className="text-sm font-semibold">
              Semana del {week.label}
              {week.current && <span className="ml-2 text-xs font-medium text-amber-700 dark:text-amber-400">esta semana</span>}
            </h2>
            <span className="text-sm font-semibold">
              {week.checks.length} {week.checks.length === 1 ? "cheque" : "cheques"} · {totalsText(week.total)}
            </span>
          </div>
          <ul className="flex flex-col gap-2">
            {week.checks.map((c) => (
              <CheckRow key={c.id} check={c} onAction={(action) => setActive({ check: c, action })} />
            ))}
          </ul>
        </section>
      ))}

      <Modal open={active != null} onClose={() => setActive(null)} title={active ? ACTION_TITLES[active.action] : undefined}>
        {active && (
          <CheckActionForm
            // Remonta el formulario al cambiar de cheque o de acción.
            key={`${active.check.id}:${active.action}`}
            check={active.check}
            action={active.action}
            todayKey={todayKey}
            onDone={() => setActive(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function CheckRow({ check: c, onAction }: { check: CheckView; onAction: (action: Action) => void }) {
  const statusTone =
    c.status === "pending"
      ? "text-amber-700 dark:text-amber-400"
      : c.status === "voided"
        ? "text-foreground/50 line-through"
        : "text-foreground/60";
  return (
    <li className="rounded-lg border border-foreground/10 p-3 text-sm">
      <div className={`flex flex-col gap-1 ${GRID}`}>
        <span className="text-xs text-foreground/60 md:text-sm md:text-foreground">
          <span className="md:hidden">N° </span>
          {c.checkNumber ?? "—"}
        </span>
        <span className="min-w-0">
          <span className={`block truncate font-medium ${c.status === "voided" ? "line-through" : ""}`}>{c.description}</span>
          {c.categoryName && <span className="block truncate text-xs text-foreground/50">{c.categoryName}</span>}
        </span>
        <span className="truncate text-xs text-foreground/60 md:text-sm md:text-foreground/80">
          <span className="md:hidden">A: </span>
          {c.recipientName ?? "—"}
        </span>
        <span className="truncate text-xs text-foreground/60 md:text-sm md:text-foreground/80">
          <span className="md:hidden">Cuenta: </span>
          {c.accountName}
        </span>
        <span className="font-semibold text-red-600 md:text-right">
          {formatMoney(c.amount, c.currency)}
          {c.commission != null && (
            <span className="block text-xs font-normal text-foreground/50">+ comisión {formatMoney(c.commission, c.currency)}</span>
          )}
        </span>
        <span className="text-xs text-foreground/60 md:text-sm md:text-foreground/80">
          <span className="md:hidden">Emisión </span>
          {formatDate(c.issueDate)}
        </span>
        <span className={`text-xs font-medium md:text-sm ${statusTone}`}>
          <span className="md:hidden">Cobro </span>
          {formatDate(c.debitDate)}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-foreground/10 pt-2 text-xs">
        <span className={statusTone}>
          {CHECK_STATUS_LABELS[c.status]}
          {c.debitConfirmedAt && ` · confirmado por ${c.debitConfirmedByName ?? "—"}`}
          {c.status === "voided" && c.voidReason && ` · ${c.voidReason}`}
        </span>
        {c.status !== "voided" && (
          <span className="ml-auto flex gap-3">
            <button type="button" onClick={() => onAction("date")} className="font-medium underline">
              Cambiar fecha
            </button>
            {!c.debitConfirmedAt && (
              <button type="button" onClick={() => onAction("debited")} className="font-medium underline">
                Marcar debitado
              </button>
            )}
            <button type="button" onClick={() => onAction("void")} className="font-medium text-red-600 underline">
              Anular
            </button>
          </span>
        )}
      </div>
    </li>
  );
}

function CheckActionForm({
  check,
  action,
  todayKey,
  onDone,
}: {
  check: CheckView;
  action: Action;
  todayKey: string;
  onDone: () => void;
}) {
  const currentKey = formatDateInput(check.debitDate);
  // Marcar debitado: arranca en la fecha estimada si ya pasó, si no hoy.
  const [date, setDate] = useState(action === "debited" ? (currentKey < todayKey ? currentKey : todayKey) : currentKey);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const issue = debitDateFromKey(formatDateInput(check.issueDate));
  const dateCheck = action === "void" ? null : resolveDebitDate(date, issue, { realDebit: action === "debited", now: debitDateFromKey(todayKey) });

  async function submit() {
    setError(undefined);
    let result: CheckActionResult;
    if (action === "date") result = await changeCheckDebitDateAction(check.id, date, reason);
    else if (action === "debited") result = await markCheckDebitedAction(check.id, date, reason);
    else result = await voidCheckAction(check.id, reason);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="flex flex-col gap-3">
      <div className="rounded-lg bg-foreground/5 px-3 py-2 text-sm">
        <p className="font-medium">
          {check.description}
          {check.checkNumber && ` · N° ${check.checkNumber}`}
        </p>
        <p className="text-foreground/60">
          {formatMoney(check.amount, check.currency)} · {check.accountName} · emitido el {formatDate(check.issueDate)} · cobro{" "}
          {formatDate(check.debitDate)}
        </p>
      </div>
      {action === "void" ? (
        <>
          <p className="text-sm text-foreground/70">
            El egreso se elimina (con su comisión, si tiene) y deja de contar en el saldo, Movimientos y Reportes. Queda en
            «Anulados» con el motivo. No se puede deshacer: si el cheque se reemplazó, cargá el nuevo con «+ Egreso».
          </p>
          <TextareaField
            id="voidReason"
            label="Motivo"
            required
            rows={2}
            placeholder="Ej: se rompió y se emitió el N° 1234"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </>
      ) : (
        <>
          <DateField
            id="checkDate"
            label={action === "debited" ? "Fecha en que lo debitó el banco" : "Nueva fecha de cobro"}
            hint={
              action === "debited"
                ? "Hoy o un día anterior. Queda confirmado y ya no pasa a otra fecha."
                : "El saldo de la cuenta y su evolución se mueven a esta fecha."
            }
            error={dateCheck && !dateCheck.ok ? dateCheck.error : undefined}
            value={date}
            onChange={setDate}
          />
          <TextareaField
            id="checkReason"
            label="Motivo"
            hint="Opcional, queda en el historial del movimiento"
            rows={2}
            placeholder={action === "debited" ? "Ej: visto en el extracto" : "Ej: el banco lo debitó el lunes"}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" onClick={onDone}>
          Cancelar
        </Button>
        <SubmitButton
          pendingLabel="Guardando…"
          disabled={action === "void" ? reason.trim() === "" : !dateCheck?.ok}
          className="flex-1"
        >
          {action === "void" ? "Anular cheque" : action === "debited" ? "Marcar debitado" : "Guardar fecha"}
        </SubmitButton>
      </div>
    </form>
  );
}
