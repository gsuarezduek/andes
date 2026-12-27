import { Row } from "@/components/ui/row";
import { SubsectionTitle } from "@/components/ui/subsection-title";
import { formatArs } from "@/lib/contract";
import { formatDate } from "@/lib/datetime";
import { isServiceAlertSnoozed } from "@/lib/service-alerts";
import { ClearServiceSnoozeButton } from "@/components/vehicle/clear-service-snooze-button";
import type { VehicleDetail } from "@/lib/vehicle-detail-queries";
import { transmissionLabel, vehicleTransmission, vehicleTypeLabel } from "@/lib/vehicle-specs";

export function VehicleInfo({ vehicle }: { vehicle: VehicleDetail }) {
  return (
    <>
      {vehicle.archivedAt && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          Este vehículo está archivado (baja de {formatDate(vehicle.archivedAt)}). No aparece en el
          dashboard, los listados operativos ni los QR. Su historial se conserva.
        </p>
      )}

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <SubsectionTitle>General</SubsectionTitle>
          <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
            {vehicle.ownership === "third_party" ? (
              <>
                <Row label="Titular" value={`${vehicle.ownerName ?? "—"}${vehicle.ownerPhone ? ` · ${vehicle.ownerPhone}` : ""}`} />
                {vehicle.ownerDocNumber ? <Row label="Documento del titular" value={vehicle.ownerDocNumber} /> : null}
                {vehicle.ownerAddress ? <Row label="Domicilio del titular" value={vehicle.ownerAddress} /> : null}
                {vehicle.ownerEmail ? <Row label="Email del titular" value={vehicle.ownerEmail} /> : null}
              </>
            ) : null}
            <Row label="Año" value={vehicle.year} />
            <Row label="Color" value={vehicle.color} />
            {/* La de un auto propio sale de Tarifas y va en «Precios por día» (v292). */}
            {vehicle.ownership === "third_party" ? (
              <Row
                label="Tarifa por día (cargada a mano)"
                value={
                  vehicle.dailyRate != null ? (
                    <span>
                      {formatArs(Number(vehicle.dailyRate))}
                      {vehicle.dailyRateUpdatedAt && (
                        <span className="font-normal text-foreground/50"> · desde el {formatDate(vehicle.dailyRateUpdatedAt)}</span>
                      )}
                    </span>
                  ) : (
                    "—"
                  )
                }
              />
            ) : null}
            <Row
              label="Caja"
              value={
                transmissionLabel(vehicleTransmission(vehicle)) ? (
                  <span>
                    {transmissionLabel(vehicleTransmission(vehicle))}
                    {vehicle.transmission == null ? (
                      <span className="font-normal text-foreground/50"> · por el nombre</span>
                    ) : null}
                  </span>
                ) : undefined
              }
            />
            <Row label="Tipo" value={vehicleTypeLabel(vehicle) ?? "Auto"} />
            <Row label="Categoría de competencia" value={vehicle.competitorCategory?.label} />
            <Row
              label="GPS instalado"
              value={
                vehicle.gpsDevices.length > 0
                  ? vehicle.gpsDevices.map((d) => d.identifier).join(", ")
                  : undefined
              }
            />
            <Row label="Notas" value={vehicle.notes} />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <SubsectionTitle>Uso y service</SubsectionTitle>
          <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
            <Row label="Kilometraje" value={`${vehicle.currentKm.toLocaleString("es-AR")} km`} />
            <Row
              label="Próximo service"
              value={
                vehicle.nextServiceKm ? (
                  <span className={vehicle.currentKm >= vehicle.nextServiceKm ? "text-red-600 dark:text-red-400" : undefined}>
                    {vehicle.nextServiceKm.toLocaleString("es-AR")} km
                    {vehicle.currentKm < vehicle.nextServiceKm
                      ? ` · faltan ${(vehicle.nextServiceKm - vehicle.currentKm).toLocaleString("es-AR")} km`
                      : " · vencido"}
                  </span>
                ) : (
                  "—"
                )
              }
            />
            {isServiceAlertSnoozed(vehicle, new Date()) && (
              <Row
                label="Alerta de service"
                value={
                  <span>
                    Pospuesta hasta{" "}
                    {vehicle.serviceSnoozedUntilKm != null
                      ? `${vehicle.serviceSnoozedUntilKm.toLocaleString("es-AR")} km`
                      : formatDate(vehicle.serviceSnoozedUntil!)}
                    {vehicle.serviceSnoozedByName ? ` · por ${vehicle.serviceSnoozedByName}` : ""}
                    <ClearServiceSnoozeButton vehicleId={vehicle.id} />
                  </span>
                }
              />
            )}
            <Row label="Intervalo de service" value={vehicle.serviceIntervalKm ? `${vehicle.serviceIntervalKm.toLocaleString("es-AR")} km` : "—"} />
            <Row label="Líneas de combustible" value={`${vehicle.fuelLevels} líneas`} />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <SubsectionTitle>Documentación y seguro</SubsectionTitle>
          <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
            <Row label="Número de motor" value={vehicle.engineNumber} />
            <Row label="Chasis" value={vehicle.chassisNumber} />
            <Row label="Empresa de seguro" value={vehicle.insuranceCompany} />
            <Row label="Número de póliza" value={vehicle.insurancePolicyNumber} />
            <Row label="Mapeo VikRentCar" value={vehicle.wpCarId ? `idcar ${vehicle.wpCarId} · unidad ${vehicle.wpCarIndex}` : "Sin mapear"} />
          </div>
        </div>
      </div>
    </>
  );
}
