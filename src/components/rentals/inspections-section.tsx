"use client";

import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/datetime";
import { isLateReturn, lateReturnDetail } from "@/lib/late-return";
import { hasLateReturnLine, settlementLate, type Settlement } from "@/lib/settlement";
import { Badge } from "@/components/ui/badge";
import { resendActaEmail } from "@/app/(app)/rentals/[id]/acta-actions";
import type { RentalDetail } from "@/lib/rental-detail-queries";
import type { PendingEvidenceInput } from "@/lib/inspection-input";

type Inspection = RentalDetail["inspections"][number];

/** Badge del estado del envío del acta al CLIENTE (lo que reportó el dueño:
 *  necesita ver si el cliente realmente la recibió, para mandarla por otro
 *  medio si no). El del admin se resume aparte, más chico, solo si falló. */
function ClientEmailBadge({ inspection }: { inspection: Inspection }) {
  const status = inspection.actaClientEmailStatus;
  const error = inspection.actaClientEmailError;
  if (status === "sent") {
    return (
      <Badge tone="emerald">
        Enviada al cliente{inspection.actaClientEmailSentAt ? ` · ${formatDateTime(inspection.actaClientEmailSentAt)}` : ""}
      </Badge>
    );
  }
  if (status === "failed") {
    return <Badge tone="red">No le llegó al cliente{error ? ` — ${error}` : ""}</Badge>;
  }
  if (status === "skipped") {
    return <Badge tone="amber">No se envió al cliente{error ? ` — ${error}` : ""}</Badge>;
  }
  return <Badge tone="neutral">Sin información de envío</Badge>;
}

/** Hora en que volvió el auto y, si llegó tarde, cuánto. Solo en la
 *  devolución: es el dato del que sale el cargo por devolución tardía, y la
 *  hora del acta (`createdAt`) no lo cuenta — la recepción puede haberse hecho
 *  horas después. Se omite cuando coinciden (el caso normal) y en las
 *  devoluciones firmadas antes de que esto se registrara. */
function ReturnedAtLine({ inspection }: { inspection: Inspection }) {
  if (inspection.type !== "return_" || !inspection.returnedAt) return null;
  const settlement = (inspection.settlement as Settlement | null) ?? null;
  const late = settlement ? settlementLate(settlement) : { days: 0, hours: 0 };
  const sameAsActa =
    Math.abs(inspection.returnedAt.getTime() - inspection.createdAt.getTime()) < 5 * 60_000;
  if (sameAsActa && !isLateReturn(late)) return null;
  return (
    <p className="text-xs text-foreground/50">
      El auto volvió: {formatDateTime(inspection.returnedAt)}
      {isLateReturn(late) && (
        <span className="font-medium text-amber-700 dark:text-amber-400">
          {" "}
          · tarde {lateReturnDetail(late)}
          {settlement && hasLateReturnLine(settlement) && (settlement.lateCharge ?? 0) === 0
            ? " (sin cargo)"
            : ""}
        </span>
      )}
    </p>
  );
}

function mediaSrc(key: string) {
  return `/api/media?key=${encodeURIComponent(key)}`;
}

/** Miniatura de una foto del acta. Si el archivo ya no está en la nube (lo
 *  borró la limpieza de almacenamiento, que solo toca inspecciones con el acta
 *  guardada), muestra un aviso en vez de una imagen rota. */
function PhotoThumb({ url }: { url: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-foreground/20 p-1 text-center text-[10px] leading-tight text-foreground/50">
        Archivada (ver acta)
      </div>
    );
  }
  return (
    <a href={mediaSrc(url)} target="_blank" rel="noopener noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={mediaSrc(url)}
        alt=""
        loading="lazy"
        onError={() => setMissing(true)}
        className="aspect-square w-full rounded-lg border border-foreground/10 object-cover"
      />
    </a>
  );
}

/** Todas las fotos y videos de la inspección (el acta PDF tiene un tope), y
 *  cuántas siguen en el celular del empleado si la entrega/devolución se
 *  confirmó sin señal ("avanzar sin señal", v16): se suben solas la próxima
 *  vez que ese celular abra la app con conexión. */
function InspectionGallery({ inspection }: { inspection: Inspection }) {
  const photos = inspection.media.filter((m) => m.type === "photo");
  const videos = inspection.media.filter((m) => m.type === "video");
  const mediaIds = new Set(inspection.media.map((m) => m.id));
  const manifest = (inspection.pendingEvidence as PendingEvidenceInput[] | null) ?? [];
  const stillPending = inspection.evidenceCompletedAt
    ? 0
    : manifest.filter((e) => (e.kind === "photo" || e.kind === "video") && !mediaIds.has(e.localId)).length;
  if (photos.length === 0 && videos.length === 0 && stillPending === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-foreground/60">
        Fotos ({photos.length}){videos.length > 0 ? ` · Videos (${videos.length})` : ""}
      </p>
      {photos.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          {photos.map((m) => (
            <PhotoThumb key={m.id} url={m.url} />
          ))}
        </div>
      )}
      {videos.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {videos.map((m, i) => (
            <a key={m.id} href={mediaSrc(m.url)} target="_blank" rel="noopener noreferrer" className="text-xs font-medium underline">
              Ver video{videos.length > 1 ? ` ${i + 1}` : ""}
            </a>
          ))}
        </div>
      )}
      {stillPending > 0 && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
          {stillPending === 1 ? "1 foto sigue" : `${stillPending} fotos siguen`} en el celular de quien hizo el acta, sin
          subir: se suben solas cuando ese celular abra la app con señal.
        </p>
      )}
    </div>
  );
}

function ResendButton({ rentalId, inspectionId }: { rentalId: string; inspectionId: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const run = () =>
    start(async () => {
      setResult(null);
      const r = await resendActaEmail(rentalId, inspectionId);
      setResult(r);
    });
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="shrink-0 text-xs font-medium underline disabled:opacity-60"
      >
        {pending ? "Reenviando…" : "Reenviar acta por email"}
      </button>
      {result && !pending && (
        <p className={`text-xs ${result.ok ? "text-emerald-600" : "text-red-600"}`}>
          {result.ok ? "Reenviado." : (result.error ?? "No se pudo reenviar.")}
        </p>
      )}
    </div>
  );
}

export function InspectionsSection({
  rentalId,
  inspections,
}: {
  rentalId: string;
  inspections: RentalDetail["inspections"];
}) {
  if (inspections.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-foreground/70">Actas</h2>
      <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
        {inspections.map((insp) => (
          <li key={insp.id} className="flex flex-col gap-3 px-4 py-3 text-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                <p className="font-medium">
                  {insp.type === "handover" ? "Entrega" : "Devolución"}
                </p>
                <p className="text-xs text-foreground/50">
                  {formatDateTime(insp.createdAt)} · Responsable:{" "}
                  {insp.userName}
                </p>
                <ReturnedAtLine inspection={insp} />
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <ClientEmailBadge inspection={insp} />
                  {insp.actaAdminEmailStatus === "failed" && (
                    <Badge tone="red">Tampoco le llegó al admin</Badge>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <a
                  className="font-medium underline"
                  href={`/api/acta?inspectionId=${insp.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ver acta PDF
                </a>
                <ResendButton rentalId={rentalId} inspectionId={insp.id} />
              </div>
            </div>
            <InspectionGallery inspection={insp} />
          </li>
        ))}
      </ul>
    </div>
  );
}
