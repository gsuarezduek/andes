"use client";

import { useActionState, useState, useTransition } from "react";
import type { Currency } from "@prisma/client";
import { formatMoney } from "@/lib/contract";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormError, SelectField, TextField, compactControlClass } from "@/components/ui/fields";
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
};

export type CarView = {
  id: string;
  label: string;
  categoryId: string | null;
  categoryLabel: string | null;
  /** Más reciente primero: `prices[0]` es el vigente. */
  prices: CarPriceView[];
};

export type CategoryOption = { id: string; label: string };

const currencyPrefix = (c: Currency) => (c === "usd" ? "US$" : "$");
/** Valor inicial de un input de precio con coma decimal (formato argentino; `parseDecimal` acepta ambas). */
const priceInputValue = (p: CarPriceView | null) => (p ? String(p.dailyPrice).replace(".", ",") : "");

/** Autos de un competidor con su precio por día (cargado a mano) + alta de un auto nuevo. */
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
  const current = car.prices[0] ?? null;
  const currency = current?.currency ?? "ars";
  const [state, action] = useActionState<CompetitorFormState, FormData>(addCompetitorCarPrice.bind(null, car.id), {});

  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <button type="button" onClick={() => setOpen(true)} className="min-w-0 text-left">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {car.label}
          {car.categoryLabel ? (
            <Badge tone="blue">{car.categoryLabel}</Badge>
          ) : (
            <Badge tone="amber">sin categoría</Badge>
          )}
        </p>
        <p className="text-xs text-foreground/50">
          {current
            ? `${formatMoney(current.dailyPrice, current.currency)}/día · ${formatDate(current.quotedAt)} · ${current.createdByName}`
            : "sin precio"}
          <span className="ml-1 underline">Ver historial</span>
        </p>
      </button>

      {/* key: al guardar un precio nuevo, el form se remonta con ese valor. */}
      <form key={current?.id ?? "none"} action={action} className="flex shrink-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <input type="hidden" name="currency" value={currency} />
          <div className="relative flex-1 sm:w-36 sm:flex-none">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-foreground/50">
              {currencyPrefix(currency)}
            </span>
            <input
              name="dailyPrice"
              inputMode="decimal"
              aria-label={`Precio por día de ${car.label}`}
              defaultValue={priceInputValue(current)}
              placeholder="Precio/día"
              required
              className={`${compactControlClass} w-full tabular-nums ${currency === "usd" ? "pl-10" : "pl-6"}`}
            />
          </div>
          <SubmitButton variant="secondary" pendingLabel="…" className="h-10">
            Guardar
          </SubmitButton>
        </div>
        {state.error ? <p className="text-xs text-red-600 dark:text-red-400">{state.error}</p> : null}
      </form>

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
  const current = car.prices[0] ?? null;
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
        <form key={`price-${current?.id ?? "none"}`} action={priceAction} className="flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Nuevo precio por día</p>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <TextField
              id="dailyPrice"
              label="Precio por día"
              inputMode="decimal"
              defaultValue={priceInputValue(current)}
              required
            />
            <SelectField id="currency" label="Moneda" defaultValue={current?.currency ?? "ars"}>
              <option value="ars">$ pesos</option>
              <option value="usd">US$ dólares</option>
            </SelectField>
          </div>
          <TextField id="note" label="Nota (opcional)" placeholder="Ej. con seguro incluido, temporada alta" />
          <FormError>{priceState.error}</FormError>
          <SubmitButton className="self-start">Guardar precio</SubmitButton>
        </form>

        <form key={`car-${car.label}-${car.categoryId ?? ""}`} action={editAction} className="flex flex-col gap-3 border-t border-foreground/10 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Datos del auto</p>
          <TextField id="label" label="Auto" defaultValue={car.label} required />
          <CategorySelect categories={categories} defaultValue={car.categoryId ?? ""} />
          <FormError>{editState.error}</FormError>
          <SubmitButton variant="secondary" className="self-start">
            Guardar cambios
          </SubmitButton>
        </form>

        <div className="flex flex-col gap-2 border-t border-foreground/10 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">Historial</p>
          {car.prices.length === 0 ? (
            <p className="text-sm text-foreground/50">Sin precios cargados.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-foreground/10">
              {car.prices.map((p, i) => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div>
                    <p className="tabular-nums">
                      <span className="font-medium">{formatMoney(p.dailyPrice, p.currency)}</span>/día
                      {i === 0 ? <span className="ml-2 text-xs text-emerald-600">vigente</span> : null}
                    </p>
                    <p className="text-xs text-foreground/50">
                      {formatDateTime(p.quotedAt)} · {p.createdByName}
                    </p>
                    {p.note ? <p className="text-xs text-foreground/60">{p.note}</p> : null}
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => deleteCompetitorCarPrice(p.id))}
                    className="shrink-0 rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    Borrar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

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
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <TextField id="dailyPrice" label="Precio por día" inputMode="decimal" required />
          <SelectField id="currency" label="Moneda" defaultValue="ars">
            <option value="ars">$ pesos</option>
            <option value="usd">US$ dólares</option>
          </SelectField>
        </div>
        <TextField id="note" label="Nota (opcional)" placeholder="Ej. con seguro incluido" />
        <FormError>{state.error}</FormError>
        <SubmitButton className="self-start" pendingLabel="Agregando…">
          Agregar auto
        </SubmitButton>
      </form>
    </details>
  );
}
