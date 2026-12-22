"use client";

import { useActionState, useState } from "react";
import type { Vehicle, VehicleOwnership } from "@prisma/client";
import { TextField, SelectField, TextareaField, FormError } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { vehicleStatusLabels } from "@/lib/labels";
import type { FormState } from "./actions";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function VehicleForm({
  action,
  vehicle,
  cancelHref,
  defaultOwnership,
  competitorCategories,
  dailyRate,
}: {
  action: Action;
  // Sin dailyRate: es un Decimal, no se puede pasar de Server a Client
  // Component. Va aparte, como número (`dailyRate`).
  vehicle?: Omit<Vehicle, "dailyRate">;
  /** Tarifa de 1 día guardada. Solo se edita en un auto de tercero: la de un
   *  auto propio la trae el sync de VikRentCar. */
  dailyRate?: number | null;
  cancelHref: string;
  /** Preselección del tipo al cargar uno nuevo desde la pestaña "Terceros". */
  defaultOwnership?: VehicleOwnership;
  /** Catálogo de "Precios de la competencia" para el selector "Nosotros". */
  competitorCategories: { id: string; label: string }[];
}) {
  const [state, formAction] = useActionState(action, {});
  const [ownership, setOwnership] = useState<VehicleOwnership>(vehicle?.ownership ?? defaultOwnership ?? "own");
  const isThirdParty = ownership === "third_party";

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <SelectField
        id="ownership"
        label="Tipo"
        value={ownership}
        onChange={(e) => setOwnership(e.target.value as VehicleOwnership)}
        hint="De tercero: el auto no es de la flota propia, pero se entrega/devuelve con el mismo flujo."
      >
        <option value="own">Propio (flota)</option>
        <option value="third_party">De un tercero</option>
      </SelectField>
      {isThirdParty ? (
        <div className="grid gap-4 rounded-lg border border-foreground/10 bg-foreground/[0.02] p-3 sm:grid-cols-2">
          <TextField id="ownerName" label="Nombre del titular" required defaultValue={vehicle?.ownerName ?? ""} />
          <TextField id="ownerPhone" label="Teléfono del titular" hint="Opcional" defaultValue={vehicle?.ownerPhone ?? ""} />
          <TextField id="ownerDocNumber" label="DNI / Pasaporte / CUIT del titular" hint="Opcional. Se precarga en el contrato de cesión." defaultValue={vehicle?.ownerDocNumber ?? ""} />
          <TextField id="ownerEmail" type="email" label="Email del titular" hint="Opcional. Recibe la copia del contrato de cesión." defaultValue={vehicle?.ownerEmail ?? ""} />
          <div className="sm:col-span-2">
            <TextField id="ownerAddress" label="Domicilio del titular" hint="Opcional. Se precarga en el contrato de cesión." defaultValue={vehicle?.ownerAddress ?? ""} />
          </div>
          <div className="sm:col-span-2">
            <TextField
              id="dailyRate"
              label="Tarifa por día"
              type="text"
              inputMode="decimal"
              prefix="$"
              hint="Precio de 1 día en pesos, fijo todo el año. Con ella salen el precio del Calendario, los presupuestos y el alta de la reserva."
              defaultValue={dailyRate != null ? String(dailyRate) : ""}
            />
          </div>
        </div>
      ) : null}

      <TextField id="plate" label="Patente" required defaultValue={vehicle?.plate} maxLength={16} className="uppercase" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="brand" label="Marca" required defaultValue={vehicle?.brand} />
        <TextField id="model" label="Modelo" required defaultValue={vehicle?.model} />
      </div>
      <TextField
        id="name"
        label="Nombre"
        hint="Opcional — un apodo para el auto (ej. «El rojo»). Si está cargado, pasa a ser la referencia principal en reservas, calendario, caja, etc."
        defaultValue={vehicle?.name ?? ""}
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isTruck" defaultChecked={vehicle?.isTruck ?? false} className="size-4" />
        Es camioneta
        <span className="text-xs text-foreground/50">
          — usa el precio de pack de KM para camionetas (Configuración → Condiciones)
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="year" label="Año" type="number" inputMode="numeric" defaultValue={vehicle?.year ?? ""} min={1950} max={2100} />
        <TextField id="color" label="Color" defaultValue={vehicle?.color ?? ""} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="currentKm" label="Kilometraje actual" type="number" inputMode="numeric" defaultValue={vehicle?.currentKm ?? 0} min={0} />
        <TextField id="nextServiceKm" label="Próximo service (km)" hint="Opcional — alimenta las alertas" type="number" inputMode="numeric" defaultValue={vehicle?.nextServiceKm ?? ""} min={0} />
      </div>
      <TextField id="serviceIntervalKm" label="Intervalo de service (km)" hint="Opcional — al registrar un service, el próximo se reprograma solo (ej. 10000)" type="number" inputMode="numeric" defaultValue={vehicle?.serviceIntervalKm ?? ""} min={0} />
      <SelectField id="fuelLevels" label="Líneas de combustible" hint="Divisiones de la aguja de nafta para las inspecciones (4 a 16)" defaultValue={vehicle?.fuelLevels ?? 8}>
        {Array.from({ length: 13 }, (_, i) => i + 4).map((n) => (
          <option key={n} value={n}>
            {n} líneas
          </option>
        ))}
      </SelectField>
      <SelectField id="status" label="Estado" defaultValue={vehicle?.status ?? "available"}>
        {Object.entries(vehicleStatusLabels).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="engineNumber" label="Número de motor" defaultValue={vehicle?.engineNumber ?? ""} />
        <TextField id="chassisNumber" label="Chasis" defaultValue={vehicle?.chassisNumber ?? ""} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="insuranceCompany" label="Empresa de seguro" defaultValue={vehicle?.insuranceCompany ?? ""} />
        <TextField id="insurancePolicyNumber" label="Número de póliza" defaultValue={vehicle?.insurancePolicyNumber ?? ""} />
      </div>
      <SelectField
        id="competitorCategoryId"
        label="Categoría de competencia"
        hint="Para comparar contra otras rentadoras en Precios de la competencia (columna «Nosotros»). Opcional."
        defaultValue={vehicle?.competitorCategoryId ?? ""}
      >
        <option value="">Sin categoría</option>
        {competitorCategories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </SelectField>
      <TextareaField id="notes" label="Notas" defaultValue={vehicle?.notes ?? ""} />

      <FormError>{state.error}</FormError>

      <div className="flex gap-3">
        <SubmitButton>{vehicle ? "Guardar cambios" : "Crear vehículo"}</SubmitButton>
        <ButtonLink href={cancelHref} variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
