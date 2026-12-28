"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { TabBar } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { PaymentIcon } from "@/components/ui/icons";
import { formatArs, formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { AddPaymentForm, type AddPaymentFormProps } from "./add-payment-button";
import { EditPriceForm, type EditPriceFormProps } from "@/app/(app)/rentals/[id]/edit-price-form";
import { CorrectTotalForm, type CorrectTotalFormProps } from "./correct-total-form";
import { changeRentalCurrency } from "@/app/(app)/rentals/[id]/currency-actions";

/** Vista previa de «Pasar a dólares» / «Volver a pesos» (`planRentalCurrencyChange`). */
export type CurrencyChangePreview =
  | { error: string }
  | {
      to: Currency;
      /** Dólar de precios de hoy. */
      rate: number;
      previousTotal: number;
      newTotal: number;
      /** Seña y pagado, ya en la moneda nueva. */
      sena: number;
      paid: number;
      /** Solo a dólares: el alquiler con los precios en USD de Tarifas, de referencia. */
      listRent: number | null;
    };

export type RentalMoneySummary = {
  currency: Currency;
  balance: number | null;
  /** Saldo en pesos al dólar de precios de hoy (solo en dólares). */
  balanceArsToday: number | null;
  rateToday: number | null;
};

type Tab = "pagos" | "precio" | "correccion" | "moneda";
const TAB_LABELS: Record<Tab, string> = { pagos: "Pagos", precio: "Precio y extras", correccion: "Corregir total", moneda: "Moneda" };

/**
 * Ícono $ del encabezado de la reserva (v277): en una sola ventana, «Pagos»
 * (agregar un pago), «Precio y extras» (v229), «Corregir total» (admin, con la
 * reserva finalizada, v295) y «Moneda» (pasar a dólares o volver a pesos). Cada pestaña aparece solo si aplica al estado de la reserva.
 */
export function RentalMoneyButton({
  rentalId,
  summary,
  payment,
  price,
  correction,
  currencyChange,
}: {
  rentalId: string;
  summary: RentalMoneySummary;
  payment: Omit<AddPaymentFormProps, "rentalId"> | null;
  price: Omit<EditPriceFormProps, "rentalId"> | null;
  correction: Omit<CorrectTotalFormProps, "rentalId" | "onDone"> | null;
  currencyChange: { from: Currency; usdRate: number | null; preview: CurrencyChangePreview } | null;
}) {
  const tabs: Tab[] = [
    ...(payment ? (["pagos"] as const) : []),
    ...(price ? (["precio"] as const) : []),
    ...(correction ? (["correccion"] as const) : []),
    ...(currencyChange ? (["moneda"] as const) : []),
  ];
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(tabs[0] ?? "pagos");
  // Cada apertura vuelve a montar los formularios: arrancan vacíos.
  const [session, setSession] = useState(0);

  if (tabs.length === 0) return null;
  const title = tabs.length === 1 ? (tab === "pagos" ? "Agregar pago" : TAB_LABELS[tab]) : "Pagos y precio";

  function openModal() {
    setTab(tabs[0]);
    setSession((n) => n + 1);
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        title="Pagos y precio"
        aria-label="Pagos y precio"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-foreground/60 transition-colors hover:bg-foreground/5 hover:text-foreground"
      >
        <PaymentIcon />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        {tabs.length > 1 && (
          <div className="mb-4">
            <TabBar
              sections={tabs.map((t) => TAB_LABELS[t])}
              active={tabs.indexOf(tab)}
              onChange={(i) => setTab(tabs[i])}
            />
          </div>
        )}
        {tab === "pagos" && payment && (
          <>
            {summary.currency === "usd" && <UsdBalanceNote summary={summary} />}
            <AddPaymentForm
              key={session}
              rentalId={rentalId}
              {...payment}
              onDone={() => setOpen(false)}
              onCancel={() => setOpen(false)}
            />
          </>
        )}
        {tab === "precio" && price && <EditPriceForm key={session} rentalId={rentalId} {...price} />}
        {tab === "correccion" && correction && (
          <CorrectTotalForm key={session} rentalId={rentalId} {...correction} onDone={() => setOpen(false)} />
        )}
        {tab === "moneda" && currencyChange && (
          <CurrencyPanel
            key={session}
            rentalId={rentalId}
            from={currencyChange.from}
            usdRate={currencyChange.usdRate}
            preview={currencyChange.preview}
            onDone={() => setOpen(false)}
          />
        )}
      </Modal>
    </>
  );
}

function UsdBalanceNote({ summary }: { summary: RentalMoneySummary }) {
  return (
    <p className="mb-3 rounded-lg bg-foreground/5 px-3 py-2 text-xs text-foreground/70">
      Reserva en dólares
      {summary.balance != null ? (
        <>
          {": "}saldo <span className="font-medium">{formatMoney(summary.balance, "usd")}</span>
          {summary.balanceArsToday != null && summary.balance > 0
            ? ` (${formatArs(summary.balanceArsToday)} con el dólar de precios de hoy, ${formatArs(summary.rateToday)})`
            : ""}
        </>
      ) : null}
      .{" "}
      <HelpTip>
        Un pago en pesos salda lo que vale en dólares al dólar de precios del día; uno en dólares, lo que se pagó en
        dólares.
      </HelpTip>
    </p>
  );
}

function CurrencyPanel({
  rentalId,
  from,
  usdRate,
  preview,
  onDone,
}: {
  rentalId: string;
  from: Currency;
  usdRate: number | null;
  preview: CurrencyChangePreview;
  onDone: () => void;
}) {
  const [totalInput, setTotalInput] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const router = useRouter();

  const current =
    from === "usd" ? (
      <p className="text-sm">
        Esta reserva está en <span className="font-medium">dólares</span>
        {usdRate ? ` (se pasó con el dólar de precios a ${formatArs(usdRate)})` : ""}.
      </p>
    ) : (
      <p className="text-sm">
        Esta reserva está en <span className="font-medium">pesos</span>.
      </p>
    );

  if ("error" in preview) {
    return (
      <div className="flex flex-col gap-3">
        {current}
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">{preview.error}</p>
      </div>
    );
  }

  const to = preview.to;
  const manual = totalInput.trim() ? parseAmount(totalInput) : null;
  const total = manual ?? preview.newTotal;
  const balance = Math.round((total - preview.sena - preview.paid) * 100) / 100;
  const invalid = totalInput.trim() !== "" && (manual == null || manual <= 0);

  function confirm() {
    setError(undefined);
    start(async () => {
      const res = await changeRentalCurrency(rentalId, to, totalInput);
      if (res.error) {
        setError(res.error);
        return;
      }
      onDone();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {current}
      <div className="divide-y divide-foreground/10 rounded-lg bg-foreground/5 px-3 text-sm">
        <PreviewRow label="Dólar de precios de hoy" value={formatArs(preview.rate)} />
        <PreviewRow
          label="Total"
          value={`${formatMoney(preview.previousTotal, from)} → ${formatMoney(total, to)}`}
        />
        <PreviewRow label="Pagado" value={formatMoney(preview.sena + preview.paid, to)} />
        <PreviewRow label="Saldo" value={formatMoney(balance, to)} strong />
      </div>
      <TextField
        id="currency_total"
        label={to === "usd" ? "Total en dólares" : "Total en pesos"}
        type="text"
        inputMode="decimal"
        prefix={to === "usd" ? "US$" : "$"}
        placeholder={String(preview.newTotal)}
        value={totalInput}
        onChange={(e) => setTotalInput(e.target.value)}
        error={invalid ? "Un número mayor a cero." : undefined}
        hint={
          <>
            Vacío = el convertido.{" "}
            <HelpTip>
              <span>Escribí otro total si cerraste un precio redondo con el cliente.</span>
              {to === "usd" && preview.listRent != null && (
                <span>
                  Con los precios en USD de Tarifas, el alquiler solo (sin extras ni traslado) es{" "}
                  {formatMoney(preview.listRent, "usd")}.
                </span>
              )}
            </HelpTip>
          </>
        }
      />
      <p className="flex items-center gap-1.5 text-xs text-foreground/60">
        {to === "usd"
          ? "Los pagos cargados pasan a dólares al dólar del día en que se pagaron."
          : "Los pagos vuelven a contar por los pesos que entraron a Caja."}
        {to === "usd" && <HelpTip>Caja sigue registrando cada pago en su moneda.</HelpTip>}
      </p>
      {to === "usd" && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          La entrega, la devolución, las extensiones y las actas salen en dólares, y el total no se le manda a la
          orden de la web. Después de la entrega la moneda ya no se puede cambiar.
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="button" disabled={pending || invalid} onClick={confirm}>
        {pending ? "Guardando…" : to === "usd" ? "Pasar a dólares" : "Volver a pesos"}
      </Button>
    </div>
  );
}

function PreviewRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <span className="text-foreground/60">{label}</span>
      <span className={`text-right tabular-nums ${strong ? "font-semibold" : ""}`}>{value}</span>
    </div>
  );
}
