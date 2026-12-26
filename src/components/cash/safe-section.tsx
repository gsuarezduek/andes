import { formatMoney } from "@/lib/contract";
import { HelpTip } from "@/components/ui/help-tip";
import { formatDateTime } from "@/lib/datetime";
import { SafeMovementRow } from "./safe-movement-row";
import { TransferList } from "./transfer-list";
import type { AccountTransferRow } from "@/lib/account-transfers-queries";
import type { SafeMovementEditRow, SafeMovementRow as SafeMovementRowData } from "@/lib/safe";

/**
 * Cuerpo del historial de la Caja fuerte (traspasos + movimientos viejos +
 * ediciones; la "Billetera" se sacó en v183) — vive en su propia página,
 * `/caja/saldos/caja-fuerte` (mismo patrón que `/caja/saldos/[id]` para una cuenta propia; la Caja
 * fuerte ya no tiene su propia pestaña en Caja, ver v44). El título y el
 * saldo grande quedan en la página, no acá. Ya no se cargan movimientos desde
 * acá: el efectivo entra y sale con "Mover entre cuentas" (pestaña Saldos),
 * así que el historial tiene dos partes: los traspasos y los movimientos
 * anteriores (cargados antes de eso, sin cuenta de origen; se conservan tal
 * cual y se pueden corregir con `SafeMovementRow`).
 */
export function SafeSection({
  movements,
  transfers,
  edits,
}: {
  movements: SafeMovementRowData[];
  transfers: AccountTransferRow[];
  edits?: SafeMovementEditRow[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <p className="flex items-center gap-1.5 text-xs text-foreground/50">
        Efectivo físico guardado.
        <HelpTip>
          No se relaciona con los ingresos y egresos de reservas. Para meter o sacar efectivo, usá «Mover entre cuentas».
        </HelpTip>
      </p>
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/50">Traspasos</h3>
        <TransferList transfers={transfers} perspectiveSafe emptyText="Sin traspasos hacia o desde la caja fuerte." />
      </div>

      {movements.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/50">
            Movimientos anteriores
          </h3>
          <ul className="flex flex-col gap-2">
            {movements.map((m) => (
              <SafeMovementRow key={`${m.id}:${m.description}:${m.amount}`} movement={m} />
            ))}
          </ul>
        </div>
      )}

      {edits && edits.length > 0 && (
        <div className="mt-2 flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/50">
            Historial de ediciones (caja fuerte)
          </h3>
          <ul className="flex flex-col gap-2">
            {edits.map((e) => (
              <li key={e.id} className="rounded-lg border border-foreground/10 px-3 py-2 text-sm">
                <p className={e.action === "deleted" ? "text-red-600" : ""}>
                  {e.action === "deleted"
                    ? `Eliminado — ${e.movementDescription} (${formatMoney(e.movementAmount, e.movementCurrency)})`
                    : (e.changes ?? []).map((c) => `${c.field}: ${c.from} → ${c.to}`).join(" · ")}
                </p>
                <p className="mt-1 text-xs text-foreground/50">
                  {e.editedByName} · {formatDateTime(e.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
