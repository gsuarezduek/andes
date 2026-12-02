"use client";

import { useActionState, useState, useTransition } from "react";
import type { Currency } from "@prisma/client";
import { formatMoney } from "@/lib/contract";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { formatDateKey } from "@/lib/competitor-prices/manual";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormError, SelectField, TextField } from "@/components/ui/fields";
import { QuoteDetailsForm, QuoteFields } from "../quote-fields";
import {
  addCompetitorCarPrice,
  createCompetitorCar,
  deleteCompetitorCar,
  deleteCompetitorCarPrice,
  updateCompetitorCar,
  type CompetitorFormState,
} from "../actions";

export type CarPriceView = {
  id: string;
  dailyPrice: number;
  currency: Currency;
  quotedAt: Date;
  createdByName: string;
  note: string | null;
  /** "YYYY-MM-DD"; null en precios viejos cargados sin fechas. */
  pickupDate: string | null;
  returnDate: string | null;
  days: number | null;
  totalPrice: number | null;
  quoteUrl: string | null;
  availability: "available" | "limited";
  quotedModel: string | null;
  location: string | null;
};

export type CarView = {
  id: string;
  label: string;
  categoryId: string | null;
  categoryLabel: string | null;
  /** Más reciente primero. */
  prices: CarPriceView[];
};

export type CategoryOption = { id: string; label: string };

/** "08/12 → 11/12 · 3 días" o "sin fechas". */
function rentalText(p: CarPriceView): string {
  if (!p.pickupDate) return "sin fechas";
  const range = `${formatDateKey(p.pickupDate, true)}${p.returnDate ? ` → ${formatDateKey(p.returnDate, true)}` : ""}`;
  return p.days ? `${range} · ${p.days} ${p.days === 1 ? "día" : "días"}` : range;
}

/** Autos de un competidor con su última cotización + alta de un auto nuevo. */
export function CompetitorCars({
  competitorId,
  cars,
  categories,
}: {
  competitorId: string;
  cars: CarView[];
  categories: CategoryOption[];
}) {
  return (
    <div className="flex flex-col">
      {cars.length > 0 ? (
        <ul className="flex flex-col divide-y divide-foreground/5">
          {cars.map((car) => (
            <CarRow key={car.id} car={car} categories={categories} />
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-foreground/50">Todavía no cargaste autos de este competidor.</p>
      )}
      <NewCarForm competitorId={competitorId} categories={categories} />
    </div>
  );
}

function CarRow({ car, categories }: { car: CarView; categories: CategoryOption[] }) {
  const [open, setOpen] = useState(false);
  const last = car.prices[0] ?? null;

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full flex-col gap-0.5 px-4 py-3 text-left hover:bg-foreground/[0.03]"
      >
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {car.label}
          {car.categoryLabel ? <Badge tone="blue">{car.categoryLabel}</Badge> : <Badge tone="amber">sin categoría</Badge>}
          {car.prices.length > 1 ? (
            <span className="text-xs font-normal text-foreground/50">{car.prices.length} cotizaciones</span>
          ) : null}
        </span>
        <span className="text-xs text-foreground/60">
          {last ? (
            <>
              <span className="font-medium text-foreground">{formatMoney(last.dailyPrice, last.currency)}/día</span>
              {" · "}
              {rentalText(last)} · cotizado {formatDate(last.quotedAt).slice(0, 5)}
              {last.quoteUrl ? " · 🔗" : ""}
              {last.availability === "limited" ? (
                <span className="text-amber-700 dark:text-amber-400"> · disp. limitada</span>
              ) : null}
              {last.quotedModel ? ` · cotizado como ${last.quotedModel}` : ""}
            </>
          ) : (
            "sin precio"
          )}
        </span>
      </button>
      <CarModal car={car} categories={categories} open={open} onClose={() => setOpen(false)} />
    </li>
  );
}

function CarModal({
  car,
  categories,
  open,
  onClose,
}: {
  car: CarView;
  categories: CategoryOption[];
  open: boolean;
  onClose: () => void;
}) {
  const last = car.prices[0] ?? null;
  const [priceState, priceAction] = useActionState<CompetitorFormState, FormData>(
    addCompetitorCarPrice.bind(null, car.id),
    {},
  );
  const [editState, editAction] = useActionState<CompetitorFormState, FormData>(
    updateCompetitorCar.bind(null, car.id),
    {},
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  function run(fn: () => Promise<CompetitorFormState>, after?: () => void) {
    startTransition(async () => {
      await fn();
      after?.();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={car.label} className="max-w-md">
      <div className="flex flex-col gap-5">
        {/* key: después de guardar, el form se remonta vacío. */}
        <form key={`price-${last?.id ?? "none"}`} action={priceAction} className="flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Nueva cotización</p>
          <QuoteFields idPrefix={`car-${car.id}`} defaultCurrency={last?.currency ?? "ars"} withNote />
          <FormError>{priceState.error}</FormError>
          <SubmitButton className="self-start">Guardar cotización</SubmitButton>
        </form>

        <div className="flex flex-col gap-2 border-t border-foreground/10 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Historial</p>
          {car.prices.length === 0 ? (
            <p className="text-sm text-foreground/50">Sin cotizaciones cargadas.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-foreground/10">
              {car.prices.map((p) => (
                <HistoryItem key={p.id} price={p} pending={pending} onDelete={() => run(() => deleteCompetitorCarPrice(p.id))} />
              ))}
            </ul>
          )}
        </div>

        <form
          key={`car-${car.label}-${car.categoryId ?? ""}`}
          action={editAction}
          className="flex flex-col gap-3 border-t border-foreground/10 pt-4"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Datos del auto</p>
          <TextField id="label" label="Auto" defaultValue={car.label} required />
          <CategorySelect categories={categories} defaultValue={car.categoryId ?? ""} />
          <FormError>{editState.error}</FormError>
          <SubmitButton variant="secondary" className="self-start">
            Guardar cambios
          </SubmitButton>
        </form>

        <div className="border-t border-foreground/10 pt-4">
          {confirmDelete ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-red-700 dark:text-red-400">¿Borrar este auto y todo su historial?</span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)} disabled={pending}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={pending}
                  onClick={() => run(() => deleteCompetitorCar(car.id), onClose)}
                >
                  {pending ? "Borrando…" : "Sí, borrar"}
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="text-sm font-medium text-red-600 hover:underline"
            >
              Borrar auto
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function HistoryItem({ price: p, pending, onDelete }: { price: CarPriceView; pending: boolean; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <li className="flex flex-col gap-2 py-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="tabular-nums">
            <span className="font-medium">{formatMoney(p.dailyPrice, p.currency)}</span>/día
            {p.totalPrice != null ? (
              <span className="text-foreground/60"> · total {formatMoney(p.totalPrice, p.currency)}</span>
            ) : null}
            {p.availability === "limited" ? (
              <span className="text-xs text-amber-700 dark:text-amber-400"> · disp. limitada</span>
            ) : null}
          </p>
          <p className="text-xs text-foreground/60">
            Alquiler: {rentalText(p)}
            {p.location ? ` · ${p.location}` : ""}
          </p>
          {p.quotedModel ? <p className="text-xs text-foreground/60">Modelo cotizado: {p.quotedModel}</p> : null}
          <p className="text-xs text-foreground/50">
            Cotizado {formatDateTime(p.quotedAt)} · {p.createdByName}
          </p>
          {p.note ? <p className="whitespace-pre-wrap break-words text-xs text-foreground/60">{p.note}</p> : null}
          {p.quoteUrl ? (
            <a href={p.quoteUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium underline">
              Ver cotización →
            </a>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="rounded-md px-2 py-1 text-xs text-foreground/70 hover:bg-foreground/5"
          >
            {editing ? "Cerrar" : "Corregir"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onDelete}
            className="rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-500/10 disabled:opacity-50"
          >
            Borrar
          </button>
        </div>
      </div>
      {editing ? (
        <div className="rounded-lg border border-foreground/10 p-3">
          <QuoteDetailsForm
            kind="price"
            id={p.id}
            initial={{
              note: p.note,
              location: p.location,
              quoteUrl: p.quoteUrl,
              quotedModel: p.quotedModel,
              availability: p.availability,
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

function CategorySelect({ categories, defaultValue }: { categories: CategoryOption[]; defaultValue: string }) {
  return (
    <SelectField
      id="categoryId"
      label="Categoría"
      defaultValue={defaultValue}
      hint="Para compararlo contra nuestra flota. Sin categoría se guarda igual, pero no entra en la comparación."
    >
      <option value="">Sin categoría</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </SelectField>
  );
}

function NewCarForm({ competitorId, categories }: { competitorId: string; categories: CategoryOption[] }) {
  // `<form action>` vacía los campos al terminar: queda listo para el próximo auto.
  const [state, action] = useActionState<CompetitorFormState, FormData>(
    createCompetitorCar.bind(null, competitorId),
    {},
  );
  return (
    <details className="group border-t border-foreground/10">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-foreground/70 hover:text-foreground">
        + Agregar auto
      </summary>
      <form action={action} className="flex flex-col gap-3 px-4 pb-4">
        <TextField id="label" label="Auto" placeholder="Ej. Fiat Cronos 1.3" required />
        <CategorySelect categories={categories} defaultValue="" />
        <p className="text-xs text-foreground/50">
          Los precios se cargan después, tocando el auto o desde &quot;Cargar precios&quot;.
        </p>
        <FormError>{state.error}</FormError>
        <SubmitButton className="self-start" pendingLabel="Agregando…">
          Agregar auto
        </SubmitButton>
      </form>
    </details>
  );
}
