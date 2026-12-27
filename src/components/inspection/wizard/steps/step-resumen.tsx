import { languageLabels } from "@/lib/labels";
import { HelpTip } from "@/components/ui/help-tip";
import { formatMoney } from "@/lib/contract";
import { Row } from "@/components/ui/row";
import { draftDatesLabel } from "../pickup";
import type { StepContext } from "../context";

export function StepResumen({ ctx }: { ctx: StepContext }) {
  const { draft, props, isHandover, maxFuel, kmDriven, settlement, photosPending, photosFailed, online, queuedSubmit } = ctx;
  return (
    <div className="flex flex-col gap-3">
      <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
        {isHandover && <Row label="Cliente" value={draft.clientName || "—"} />}
        {isHandover && <Row label="Alquiler" value={draftDatesLabel(draft, props.pickupContext, props.datesLabel)} />}
        <Row label="Vehículo" value={props.vehicle?.label ?? props.vehicleOptions.find((v) => v.id === draft.vehicleId)?.label ?? "—"} />
        <Row label="Kilometraje" value={`${Number(draft.km || 0).toLocaleString("es-AR")} km`} />
        <Row label="Nafta" value={`${draft.fuelLevel}/${maxFuel}`} />
        {props.returnContext && <Row label="Km recorridos" value={`${kmDriven.toLocaleString("es-AR")} km`} />}
        {settlement && settlement.balanceDue > 0 && (
          <Row label="Saldo a cobrar" value={formatMoney(settlement.balanceDue, ctx.props.currency ?? "ars")} tone="warn" />
        )}
        {settlement && settlement.depositReturn > 0 && (
          <Row label="Depósito a devolver" value={formatMoney(settlement.depositReturn, ctx.props.currency ?? "ars")} />
        )}
        <Row label="Fallas checklist" value={String(Object.values(draft.checklist).filter((v) => v === "fail").length)} />
        <Row label="Daños nuevos" value={String(draft.damages.length)} />
        <Row label="Fotos" value={String(draft.photos.filter((p) => p.key).length)} />
        <Row label="Idioma del acta" value={languageLabels[draft.language]} />
      </div>
      {photosPending && (
        <p className="text-xs text-amber-600">
          {online
            ? "Hay fotos terminando de subir en segundo plano — no hace falta esperarlas para confirmar."
            : "Hay fotos pendientes; se subirán solas al volver la señal (no bloquean la confirmación)."}
        </p>
      )}
      {photosFailed && (
        <p className="text-xs text-amber-600">
          Alguna foto no subió. Se puede confirmar igual: después recargá la app en este teléfono o volvé a sacarla.
        </p>
      )}
      {queuedSubmit && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
          Sin señal: se confirma sola cuando vuelva. Si cerrás la app antes, vas a tener que entrar acá y tocar el botón de nuevo.
        </p>
      )}
      <p className="flex items-center gap-1.5 text-xs text-foreground/50">
        {isHandover
          ? "Al guardar, el alquiler pasa a activo y el auto a alquilado."
          : "Al guardar, el alquiler se finaliza y el auto vuelve a disponible."}
        <HelpTip>
          No hace falta esperar a que suba toda la evidencia: las fotos, la firma (si quedó pendiente), el acta y los
          emails se terminan en segundo plano.
        </HelpTip>
      </p>
    </div>
  );
}
