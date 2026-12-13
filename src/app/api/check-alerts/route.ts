import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { isValidCronRequest } from "@/lib/cron-auth";
import { runCheckDebitAlerts } from "@/lib/check-alerts-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aviso de cheques que se debitan (v211). El cron de `/api/sync` ya lo corre
 * solo todos los días desde las 07:00; esta ruta sirve para simularlo:
 * `?date=YYYY-MM-DD` corre el aviso como si hoy fuera ese día y, por
 * defecto, solo devuelve las tareas que crearía, sin crearlas
 * (`?dryRun=0` las crea de verdad, solo para hoy). Autenticación por
 * CRON_SECRET, igual que /api/sync (excluida del proxy de auth).
 *
 *   curl -X POST "https://andes.mdzrentacar.com/api/check-alerts?date=2027-01-08" \
 *        -H "Authorization: Bearer $CRON_SECRET"
 */
export async function POST(req: NextRequest) {
  if (!env.hasCronSecret) {
    return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 503 });
  }
  if (!isValidCronRequest(req, env.cronSecret)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const date = params.get("date")?.trim() || undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date tiene que ser YYYY-MM-DD" }, { status: 400 });
  }
  const dryRun = params.get("dryRun") !== "0";
  // Crear de verdad solo para hoy: una fecha simulada nunca escribe.
  if (date && !dryRun) {
    return NextResponse.json({ error: "Con date, solo dryRun (la simulación no crea tareas)" }, { status: 400 });
  }

  const result = await runCheckDebitAlerts({ todayKey: date, dryRun });
  return NextResponse.json(result ?? { skipped: "antes de las 07:00 (hora de Mendoza)" });
}
