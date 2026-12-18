import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/contract";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { jurisdictionLabel } from "@/lib/traffic-fines/jurisdictions";
import { fineWhenLabel } from "@/lib/traffic-fines/present";
import { FINE_STATUS_LABEL, FINE_STATUS_TONE } from "@/lib/traffic-fines/status";

/**
 * Multas de una reserva o de un auto (v251), compactas. Sin multas no se
 * muestra nada. El detalle y los cambios de estado viven en Vehículos → Multas.
 */
export async function FinesSummary({ rentalId, vehicleId }: { rentalId?: string; vehicleId?: string }) {
  const fines = await prisma.trafficFine.findMany({
    where: rentalId ? { rentalId } : { vehicleId },
    include: {
      vehicle: { select: { plate: true, name: true, brand: true, model: true } },
      rental: { select: { clientName: true } },
    },
    orderBy: { occurredAt: "desc" },
    take: 50,
  });
  if (fines.length === 0) return null;
  const open = fines.filter((f) => f.status === "pending" || f.status === "notified" || f.status === "disputed").length;

  return (
    <section
      className={`flex flex-col gap-2 rounded-lg border p-3 text-sm ${open > 0 ? "border-red-500/30 bg-red-500/5" : "border-foreground/10"}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className={`font-semibold ${open > 0 ? "text-red-700 dark:text-red-400" : ""}`}>
          Multas de tránsito ({fines.length})
        </h2>
        <Link href="/fines?show=all" className="text-xs underline">
          Ver en Multas
        </Link>
      </div>
      <ul className="flex flex-col gap-1.5">
        {fines.map((f) => (
          <li key={f.id} className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {fineWhenLabel(f)} · {jurisdictionLabel(f.jurisdiction)}
                {f.amount != null ? ` · ${formatMoney(Number(f.amount), "ars")}` : ""}
              </span>
              <Badge tone={FINE_STATUS_TONE[f.status]}>{FINE_STATUS_LABEL[f.status]}</Badge>
            </div>
            <span className="text-xs text-foreground/60">
              Acta {f.actaNumber}
              {f.description ? ` · ${f.description}` : ""}
              {rentalId ? ` · ${vehicleLabelWithPlate(f.vehicle)}` : ` · ${f.rental ? f.rental.clientName : "sin reserva"}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
