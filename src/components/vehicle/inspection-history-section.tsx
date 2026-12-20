import { SectionTitle } from "@/components/ui/section-title";
import { formatDate, formatDateTime } from "@/lib/datetime";
import type { VehicleDetail } from "@/lib/vehicle-detail-queries";
import { effectiveKm, latestKmCorrection } from "@/lib/inspection-km";
import { KmCorrectionButton } from "@/components/vehicle/km-correction-button";

export function InspectionHistorySection({
  inspections,
  canCorrect,
}: {
  inspections: VehicleDetail["inspections"];
  canCorrect: boolean;
}) {
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>Inspecciones ({inspections.length})</SectionTitle>
      {inspections.length === 0 ? (
        <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">Sin inspecciones.</p>
      ) : (
        <div className="divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
          {[...inspections].reverse().map((insp) => {
            const typeLabel = insp.type === "handover" ? "Entrega" : "Devolución";
            const correction = latestKmCorrection(insp);
            const eventDate = insp.type === "handover" ? insp.rental.startAt : insp.rental.endAt;
            return (
              <div key={insp.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">
                    {typeLabel} · {effectiveKm(insp).toLocaleString("es-AR")} km
                  </p>
                  {correction && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Km corregido por {correction.userName} ({correction.reason}) · se firmó{" "}
                      {insp.km.toLocaleString("es-AR")} km
                    </p>
                  )}
                  <p className="text-xs text-foreground/50">{insp.rental.clientName} · {formatDateTime(insp.createdAt)}</p>
                  <p className="text-xs text-foreground/50">Responsable: {insp.userName}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <a className="font-medium underline" href={`/api/acta?inspectionId=${insp.id}`} target="_blank" rel="noopener noreferrer">
                    Acta
                  </a>
                  {canCorrect && (
                    <KmCorrectionButton
                      inspectionId={insp.id}
                      signedKm={insp.km}
                      label={`${typeLabel} del ${formatDate(eventDate)}`}
                      subtle
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
