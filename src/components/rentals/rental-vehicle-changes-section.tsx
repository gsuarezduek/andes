import { formatDateTime } from "@/lib/datetime";

export type RentalVehicleChangeRow = {
  id: string;
  fromVehicleName: string | null;
  toVehicleName: string | null;
  source: "sync" | "employee";
  reason: string | null;
  createdByName: string;
  createdAt: Date;
};

/**
 * Historial de cambios de auto de la reserva (v187): quién la asignó, la movió
 * o la dejó sin unidad (el sync o un empleado), de qué auto a cuál y por qué.
 * Colapsado: se consulta cuando hay una duda ("¿quién la pasó a este auto?").
 * No se renderiza si nunca hubo ninguno.
 */
export function RentalVehicleChangesSection({
  changes,
  autoAssigned,
}: {
  changes: RentalVehicleChangeRow[];
  autoAssigned: boolean;
}) {
  if (changes.length === 0) return null;

  return (
    <details className="rounded-xl border border-foreground/10 bg-foreground/[0.03] px-4 py-3">
      <summary className="cursor-pointer text-xs font-medium text-foreground/70">
        Historial del auto ({changes.length})
        {autoAssigned ? <span className="font-normal text-foreground/50"> · unidad elegida por el sync</span> : null}
      </summary>
      <ul className="mt-2 flex flex-col gap-2">
        {changes.map((c) => (
          <li key={c.id} className="rounded-lg bg-foreground/[0.04] px-3 py-2 text-sm">
            <p className="font-medium">
              {c.fromVehicleName ?? "Sin auto"} → {c.toVehicleName ?? "Sin auto"}
            </p>
            {c.reason && <p className="text-xs text-foreground/70">{c.reason}</p>}
            <p className="text-xs text-foreground/50">
              {c.createdByName} · {formatDateTime(c.createdAt)}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}
