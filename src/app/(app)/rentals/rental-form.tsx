"use client";

import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import type { DiscountInput } from "@/lib/agreed-discount";
import { TextField, TextareaField, SelectField, FormError } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { OptionOrTextField } from "@/components/ui/option-or-text-field";
import { languageLabels } from "@/lib/labels";
import type { FormState } from "./actions/schemas";
import { RentalPriceFields, type PriceVehicle, type RentalPriceCatalog } from "./rental-price-fields";
import type { ExtraChoice } from "@/lib/rental-price";

type VehicleOption = { id: string; label: string } & PriceVehicle;

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

const EMPTY_VALUES = {
  clientName: "",
  clientEmail: "",
  clientPhone: "",
  clientDocNumber: "",
  clientAddress: "",
  vehicleId: "",
  startAt: "",
  endAt: "",
  pickupPlace: "",
  returnPlace: "",
  language: "es",
  teamNote: "",
};

/**
 * Alta precargada: desde un chat de WhatsApp (datos y chat a vincular), desde
 * el rango marcado en el Calendario o desde un presupuesto (v230, «Pasar a
 * reserva»: además el precio, y al guardar el presupuesto queda reservado).
 */
export type RentalFormInitial = {
  source: "chat" | "calendar" | "quote";
  conversationId: string | null;
  quoteId?: string;
  values: Partial<typeof EMPTY_VALUES>;
  /** El cliente no dijo alguna de las horas: la precargada hay que confirmarla. */
  timesAssumed: boolean;
  price?: { rent: number | null; deliveryFee: number | null; extras: ExtraChoice[]; discount?: DiscountInput | null };
  /** Aviso extra arriba del formulario (presupuesto en dólares pasado a pesos, v275). */
  extraNote?: string;
};

const SOURCE_NOTE: Record<RentalFormInitial["source"], string> = {
  chat: "Datos tomados del chat de WhatsApp: revisalos antes de guardar. La reserva queda vinculada a ese chat.",
  calendar: "Auto y fechas del Calendario: completá el resto antes de guardar.",
  quote: "Datos del presupuesto: revisalos antes de guardar. Al guardar, el presupuesto queda como reservado.",
};

export function RentalForm({
  action,
  vehicles,
  placeOptions,
  priceCatalog,
  initial,
}: {
  action: Action;
  vehicles: VehicleOption[];
  /** Lugares de retiro/devolución de la web (ver `getBookingPlaceOptions`). */
  placeOptions: string[];
  /** Tarifas, lugares y extras de la web para precargar el precio (v206). */
  priceCatalog: RentalPriceCatalog;
  initial?: RentalFormInitial;
}) {
  const [state, formAction] = useActionState(action, {});
  const fieldErrors = state.fieldErrors ?? {};

  // Todos los campos van controlados: React 19 resetea los campos NO
  // controlados de un <form action> a su valor de montaje apenas termina
  // cada submit (mismo comportamiento nativo de un <form> sin JS, ver
  // requestFormReset) — sin esto, un rechazo (ej. choque de fechas con otra
  // reserva del mismo auto) borraba todo lo tipeado, incluidos campos
  // obligatorios como el nombre, y "Asignar igual" nunca llegaba a
  // reenviar el auto/fechas que el empleado realmente había elegido.
  const [values, setValues] = useState({ ...EMPTY_VALUES, ...initial?.values });
  const setField =
    (key: keyof typeof values) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value }));
  const setValue = (key: keyof typeof values) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  // La devolución arranca en la fecha y hora del retiro, así el selector se
  // abre en ese mes y solo hay que mover el día. La sigue mientras el
  // empleado no la toque; si la tocó, solo se corre cuando el retiro la pasa.
  // Si queda igual al retiro, el alta la rechaza ("debe ser posterior").
  const [endFollowsStart, setEndFollowsStart] = useState(!initial?.values.endAt);
  const onStartChange = (e: ChangeEvent<HTMLInputElement>) => {
    const startAt = e.target.value;
    setValues((v) => ({
      ...v,
      startAt,
      endAt: startAt && (endFollowsStart || !v.endAt || v.endAt <= startAt) ? startAt : v.endAt,
    }));
  };
  const onEndChange = (e: ChangeEvent<HTMLInputElement>) => {
    setEndFollowsStart(false);
    setField("endAt")(e);
  };

  // Un auto de tercero no pasa por VikRentCar, así que nadie más carga dónde
  // se retira y se devuelve: se pide acá (obligatorio).
  const selectedVehicle = vehicles.find((v) => v.id === values.vehicleId) ?? null;
  const isThirdParty = selectedVehicle?.thirdParty ?? false;

  // Mismo criterio que EditDetailsForm: si el auto elegido se rechaza (ya
  // reservado en esas fechas, etc.), traer el <select> a la vista además de
  // resaltarlo en rojo — puede quedar arriba, fuera de pantalla, al llegar
  // scrolleando hasta el botón "Crear alquiler".
  const vehicleFieldRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (fieldErrors.vehicleId) {
      vehicleFieldRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [fieldErrors.vehicleId]);
  // El reset nativo del <form action> corrige el <select> de vuelta a su
  // primera opción de forma ASINCRÓNICA, después de que React ya renderizó
  // `value={values.vehicleId}` correcto — el DOM queda corrompido igual sin
  // que React se entere. Se reafirma a mano apenas se resuelve cada submit
  // (mismo criterio que EditDetailsForm).
  useEffect(() => {
    if (vehicleFieldRef.current) vehicleFieldRef.current.value = values.vehicleId;
  }, [state, values.vehicleId]);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {initial ? (
        <>
          {initial.conversationId ? <input type="hidden" name="conversationId" value={initial.conversationId} /> : null}
          {initial.quoteId ? <input type="hidden" name="quoteId" value={initial.quoteId} /> : null}
          <p className="rounded-lg bg-foreground/5 px-3 py-2 text-sm">
            {SOURCE_NOTE[initial.source]}
            {initial.source !== "chat" && initial.conversationId ? " Queda vinculada al chat de WhatsApp." : ""}
          </p>
          {initial.extraNote ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
              {initial.extraNote}
            </p>
          ) : null}
        </>
      ) : null}
      <TextField
        id="clientName"
        label="Nombre del cliente"
        value={values.clientName}
        onChange={setField("clientName")}
        required
        error={fieldErrors.clientName}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="clientEmail"
          label="Email"
          type="email"
          value={values.clientEmail}
          onChange={setField("clientEmail")}
          hint="Opcional — para enviar el acta"
          error={fieldErrors.clientEmail}
        />
        <TextField
          id="clientPhone"
          label="Teléfono"
          value={values.clientPhone}
          onChange={setField("clientPhone")}
          hint="Opcional"
          error={fieldErrors.clientPhone}
        />
      </div>
      <TextField
        id="clientDocNumber"
        label="Nro. de documento"
        value={values.clientDocNumber}
        onChange={setField("clientDocNumber")}
        hint="Opcional"
        error={fieldErrors.clientDocNumber}
      />
      <TextField
        id="clientAddress"
        label="Domicilio en Mendoza"
        value={values.clientAddress}
        onChange={setField("clientAddress")}
        hint="Opcional"
        error={fieldErrors.clientAddress}
      />

      <SelectField
        ref={vehicleFieldRef}
        id="vehicleId"
        label="Vehículo"
        value={values.vehicleId}
        onChange={setField("vehicleId")}
        hint={
          isThirdParty
            ? "Se puede asignar más tarde"
            : "Se puede asignar más tarde. Andes lo bloquea solo en la web: no hace falta cargarla en VikRentCar"
        }
        error={fieldErrors.vehicleId}
      >
        <option value="">Sin asignar</option>
        {vehicles.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </SelectField>
      {/* Se reenvía tal cual — no es el empleado quien la arma. Si vuelve a
          mandar el mismo auto+fechas (mismo choque) esto salta la validación
          una sola vez; si cambia cualquiera de los tres, deja de coincidir y
          se revalida (ver overlapKey en actions/create.ts). */}
      <input type="hidden" name="confirmOverlapFor" value={state.overlapKey ?? ""} />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="startAt"
          label="Retiro"
          type="datetime-local"
          value={values.startAt}
          onChange={onStartChange}
          required
          error={fieldErrors.startAt}
        />
        <TextField
          id="endAt"
          label="Devolución"
          type="datetime-local"
          value={values.endAt}
          onChange={onEndChange}
          min={values.startAt || undefined}
          required
          error={fieldErrors.endAt}
        />
      </div>

      {initial?.timesAssumed ? (
        <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
          El cliente no dijo todos los horarios. Confirmá la hora de retiro y la de devolución.
        </p>
      ) : null}

      {isThirdParty && (
        <div className="grid gap-4 sm:grid-cols-2">
          <OptionOrTextField
            id="pickupPlace"
            label="Lugar de retiro"
            options={placeOptions}
            value={values.pickupPlace}
            onChange={setValue("pickupPlace")}
            required
            error={fieldErrors.pickupPlace}
            placeholder="Ej. Aeropuerto, oficina centro…"
          />
          <OptionOrTextField
            id="returnPlace"
            label="Lugar de devolución"
            options={placeOptions}
            value={values.returnPlace}
            onChange={setValue("returnPlace")}
            required
            error={fieldErrors.returnPlace}
            placeholder="Ej. Aeropuerto, oficina centro…"
          />
        </div>
      )}

      <RentalPriceFields
        key={values.vehicleId || "none"}
        vehicle={selectedVehicle}
        startAt={values.startAt}
        endAt={values.endAt}
        catalog={priceCatalog}
        initialPlaces={initial ? { pickup: values.pickupPlace, return: values.returnPlace } : undefined}
        initialPrice={values.vehicleId === initial?.values.vehicleId ? initial?.price : undefined}
        submitState={state}
      />

      <SelectField
        id="language"
        label="Idioma del cliente"
        value={values.language}
        onChange={setField("language")}
        hint="Para el acta y los emails"
      >
        {Object.entries(languageLabels).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>

      {initial && initial.source !== "calendar" ? (
        <TextareaField
          id="teamNote"
          label="Nota para el equipo"
          hint="Queda en la reserva. Borrala si no hace falta"
          value={values.teamNote}
          onChange={(e) => setValues((v) => ({ ...v, teamNote: e.target.value }))}
          rows={2}
        />
      ) : null}

      {state.overlapConfirm ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
          <p>{state.error}</p>
          <p className="mt-1 text-xs">
            Si ya hablaste con el cliente actual y sabés que el auto va a estar libre a tiempo, podés
            asignarlo igual.
          </p>
        </div>
      ) : (
        <FormError>{state.error}</FormError>
      )}

      <div className="flex gap-3">
        <SubmitButton>{state.overlapConfirm ? "Asignar igual" : "Crear alquiler"}</SubmitButton>
        <ButtonLink href="/rentals" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
