import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import type { SyncResult } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { env } from "@/lib/env";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatDateTime } from "@/lib/datetime";
import { triggerSyncForm, triggerFleetSeed, triggerDailySummaryForm, triggerBookingPaymentBackfill } from "./actions";

export const metadata: Metadata = { title: "Sincronización — Andes" };

const resultTone: Record<SyncResult, "emerald" | "amber" | "red"> = {
  success: "emerald",
  partial: "amber",
  error: "red",
};

const resultLabel: Record<SyncResult, string> = {
  success: "OK",
  partial: "Parcial",
  error: "Error",
};

const DAILY_SUMMARY_STATUS_LABEL: Record<string, string> = {
  enviado: "Resumen enviado por email.",
  "sin-alertas": "Sin alertas vencidas — no se mandó ningún email.",
  "email-no-configurado": "Resend no está configurado (RESEND_API_KEY/EMAIL_FROM/ADMIN_EMAIL) — no se pudo enviar.",
};

export default async function SyncPage({
  searchParams,
}: {
  searchParams: Promise<{ flota?: string; resumen?: string; senas?: string }>;
}) {
  const user = await requireUser();
  const { flota, resumen, senas } = await searchParams;
  const [flotaCreated, flotaReactivated] = flota?.split("-").map(Number) ?? [];

  const logs = await prisma.syncLog.findMany({ orderBy: { createdAt: "desc" }, take: 30 });

  const transport = env.hasWpRest
    ? { label: "REST (mu-plugin)", ok: true }
    : env.hasWpMysql
      ? { label: "MySQL directo (pruebas)", ok: true }
      : { label: "Sin configurar", ok: false };

  const rentalCount = await prisma.rental.count({ where: { origin: "vikrentcar" } });
  const unassigned = await prisma.rental.count({
    where: { origin: "vikrentcar", status: "reserved", vehicleId: null },
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Sincronización con VikRentCar</h1>
          <HelpTip>
            Importa las reservas confirmadas del WordPress. La app funciona aunque el sitio esté caído.
          </HelpTip>
        </div>
      </div>

      <div className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
        <div className="flex items-center justify-between py-3 text-sm">
          <span className="text-foreground/60">Transporte</span>
          <span className="flex items-center gap-2 font-medium">
            {transport.label}
            <Badge tone={transport.ok ? "emerald" : "red"}>{transport.ok ? "activo" : "falta"}</Badge>
          </span>
        </div>
        <div className="flex items-center justify-between py-3 text-sm">
          <span className="text-foreground/60">Reservas de VikRentCar</span>
          <span className="font-medium">{rentalCount}</span>
        </div>
        <div className="flex items-center justify-between py-3 text-sm">
          <span className="text-foreground/60">Sin vehículo asignado</span>
          <span className="font-medium">{unassigned}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <form action={triggerSyncForm}>
          <SubmitButton pendingLabel="Sincronizando…">Sincronizar ahora</SubmitButton>
        </form>
        <form action={triggerFleetSeed}>
          <SubmitButton pendingLabel="Importando flota…" variant="secondary">
            Importar flota desde VikRentCar
          </SubmitButton>
        </form>
      </div>
      {flota !== undefined && (
        <p className="-mt-4 rounded-lg bg-emerald-500/10 px-4 py-2 text-sm text-emerald-700 dark:text-emerald-400">
          Flota importada: {flotaCreated} unidad{flotaCreated === 1 ? "" : "es"} nueva
          {flotaCreated === 1 ? "" : "s"}
          {flotaReactivated > 0
            ? `, ${flotaReactivated} reactivada${flotaReactivated === 1 ? "" : "s"} (volvió a estar disponible en VikRentCar)`
            : ""}
          .
        </p>
      )}
      <p className="-mt-4 text-xs text-foreground/50">
        &quot;Importar flota&quot; crea las unidades que falten con patente provisoria y reactiva las
        archivadas cuyo modelo volvió a estar disponible en VikRentCar; nunca archiva ni pisa un
        vehículo ya cargado. El cron de Railway llama a <code>POST /api/sync</code> cada 5–10 min.
      </p>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">
          Últimas corridas
        </h2>
        {logs.length === 0 ? (
          <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
            Todavía no se corrió ninguna sincronización.
          </p>
        ) : (
          <div className="divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {logs.map((log) => (
              <div key={log.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={resultTone[log.result]}>{resultLabel[log.result]}</Badge>
                    <span className="text-xs text-foreground/50">{formatDateTime(log.createdAt)}</span>
                  </div>
                  {log.message ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-foreground/60">{log.message}</p>
                  ) : null}
                </div>
                <div className="shrink-0 text-right text-xs text-foreground/50">
                  <p>+{log.imported} / ~{log.updated}</p>
                  {log.errors > 0 ? <p className="text-red-600">{log.errors} err</p> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {hasAdminAccess(user.role) && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">
              Señas de VikRentCar pendientes de importar
            </h2>
            <HelpTip>
              Crea en Caja el ingreso de las reservas ya sincronizadas con algo pagado (
              <code>totpaid</code>) que todavía no tienen su movimiento — pensado para correrlo una vez
              al activar esto. Idempotente: se puede repetir sin duplicar nada, el sync normal ya lo
              hace solo de acá en adelante.
            </HelpTip>
          </div>
          <form action={triggerBookingPaymentBackfill}>
            <SubmitButton pendingLabel="Importando…" variant="secondary">
              Importar señas pendientes
            </SubmitButton>
          </form>
          {senas !== undefined && (
            <p className="rounded-lg bg-emerald-500/10 px-4 py-2 text-sm text-emerald-700 dark:text-emerald-400">
              {senas === "0"
                ? "No había señas pendientes de importar."
                : `Se importaron ${senas} ingreso${senas === "1" ? "" : "s"} a Caja.`}
            </p>
          )}
        </section>
      )}

      {hasAdminAccess(user.role) && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Resumen diario de alertas</h2>
            <HelpTip>
              Email al admin con las devoluciones y service vencidos (mismas alertas del Home). Pensado para un cron
              diario de Railway: <code>POST /api/daily-summary</code> con <code>CRON_SECRET</code>. Si no hay nada
              vencido, no manda nada.
            </HelpTip>
          </div>
          <form action={triggerDailySummaryForm}>
            <SubmitButton pendingLabel="Enviando…" variant="secondary">
              Enviar resumen ahora
            </SubmitButton>
          </form>
          {resumen && (
            <p className="rounded-lg bg-foreground/[0.03] px-4 py-2 text-sm">
              {DAILY_SUMMARY_STATUS_LABEL[resumen] ?? resumen}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
