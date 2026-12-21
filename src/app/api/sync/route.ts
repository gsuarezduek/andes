import { NextResponse, after, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { runBookingSync } from "@/lib/sync/engine";
import { runRoomSync, type RoomSyncSummary } from "@/lib/rooms/sync";
import { isValidCronRequest } from "@/lib/cron-auth";
import { maybeRunDailyCompetitorAlerts, type AlertRunSummary } from "@/lib/competitor-prices/alerts";
import { runCheckDebitAlerts, type CheckAlertRunSummary } from "@/lib/check-alerts-server";
import { classifyPending } from "@/lib/whatsapp/classify";
import { closeWonInquiries, recordMissingWonInquiries } from "@/lib/whatsapp/inquiries";
import { autoCloseInactiveConversations, syncConfirmedStatuses } from "@/lib/whatsapp/conversations";
import { linkAccountContacts } from "@/lib/whatsapp/account-contacts";
import { maybeRunMonthlyFineCheck } from "@/lib/traffic-fines/server";
import { recordTaskStreakDays } from "@/lib/task-streak-server";
import { refreshPricingFx } from "@/lib/usd-pricing/fx-server";

export const runtime = "nodejs";
// El sync puede tardar unos segundos; no lo cachees.
export const dynamic = "force-dynamic";

/**
 * Dispara la sincronización con VikRentCar. Pensado para el cron de Railway.
 * Autenticación por secreto compartido (CRON_SECRET), NO por sesión — este
 * endpoint está excluido del proxy de auth (ver src/proxy.ts).
 *
 *   curl -X POST https://andes.mdzrentacar.com/api/sync \
 *        -H "Authorization: Bearer $CRON_SECRET"
 */
export async function POST(req: NextRequest) {
  if (!env.hasCronSecret) {
    return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 503 });
  }
  if (!isValidCronRequest(req, env.cronSecret)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  const summary = await runBookingSync();
  // Calendarios iCal de las habitaciones (Airbnb/Booking): mismo cron, sin
  // infraestructura extra. Best-effort — un fallo acá no cambia el resultado
  // (ni el status HTTP) del sync de VikRentCar.
  let rooms: RoomSyncSummary | { error: string } | null = null;
  try {
    rooms = await runRoomSync();
  } catch (e) {
    rooms = { error: e instanceof Error ? e.message : String(e) };
  }
  // Evaluación diaria de las alertas de la Competencia (v136): corre una vez
  // por día a partir de la hora configurada. Best-effort, igual que rooms.
  let competitorAlerts: AlertRunSummary | { error: string } | null = null;
  try {
    competitorAlerts = await maybeRunDailyCompetitorAlerts();
  } catch (e) {
    competitorAlerts = { error: e instanceof Error ? e.message : String(e) };
  }
  // Aviso de cheques que se debitan (v211): desde las 07:00, idempotente.
  // Best-effort, igual que rooms.
  let checkAlerts: { created: number; skippedExisting: number; reconciled: CheckAlertRunSummary["reconciled"] } | { error: string } | null = null;
  try {
    const run = await runCheckDebitAlerts();
    checkAlerts = run && { created: run.created.length, skippedExisting: run.skippedExisting.length, reconciled: run.reconciled };
  } catch (e) {
    checkAlerts = { error: e instanceof Error ? e.message : String(e) };
  }
  // Chats de WhatsApp sin etiquetar (viejos, o que fallaron al llegar). Después
  // de responder: son llamadas a la IA y no tienen que demorar al cron.
  after(async () => {
    // Antes de clasificar: los chats de proveedores y asociados de Caja pasan a internos y la IA no los analiza (v241).
    await linkAccountContacts().catch((err) => console.error("whatsapp account contacts failed", err));
    await classifyPending().catch((err) => console.error("whatsapp classify pending failed", err));
    // Después de clasificar: las consultas cuyo cliente ya reservó se cierran solas.
    await closeWonInquiries().catch((err) => console.error("whatsapp close won inquiries failed", err));
    // Y los chats que terminaron en reserva sin haber abierto una consulta quedan registrados como ganados.
    await recordMissingWonInquiries().catch((err) => console.error("whatsapp missing won inquiries failed", err));
    // Estado "Confirmado" de los chats cuya reserva vinculada quedó confirmada o paga en Andes (v175).
    await syncConfirmedStatuses().catch((err) => console.error("whatsapp confirmed statuses failed", err));
    // Cierre automático de los chats sin mensajes en 30 días, solo si se prendió en "Bandeja".
    await autoCloseInactiveConversations().catch((err) => console.error("whatsapp close inactive failed", err));
  });
  // Consulta mensual de multas en Ciudad de Mendoza (v251) y Guaymallén
  // (v252): una vez por mes, desde las 07:00 del día 1. Con candado y
  // vencimiento (TrafficFineCheck).
  after(async () => {
    await maybeRunMonthlyFineCheck().catch((err) => console.error("traffic fines monthly check failed", err));
  });
  // Foto de cada día cerrado para la racha sin vencidas de Tareas (v255):
  // apenas pasa la medianoche queda fijo el día anterior. Idempotente.
  after(async () => {
    await recordTaskStreakDays().catch((err) => console.error("task streak days failed", err));
  });
  // Dólar de precios (v267): el blue de venta, una vez por hora. Nunca tira:
  // si la API falla, queda el error en la pantalla y se usa el último valor.
  after(async () => {
    await refreshPricingFx().catch((err) => console.error("pricing fx refresh failed", err));
  });
  const status = summary.result === "error" ? 502 : 200;
  return NextResponse.json({ ...summary, rooms, competitorAlerts, checkAlerts }, { status });
}
