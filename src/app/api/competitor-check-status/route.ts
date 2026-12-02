import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { getAutoUpdateStatus } from "@/lib/competitor-prices/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Estado en vivo de "Actualizar precios ahora" (por competidor automático).
 * La pantalla lo consulta cada pocos segundos mientras hay una corrida en
 * curso — es una ruta y no una Server Action porque el ID de una acción
 * cambia en cada deploy y un polling en segundo plano quedaría roto.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  return NextResponse.json(await getAutoUpdateStatus(), { headers: { "Cache-Control": "no-store" } });
}
