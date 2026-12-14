import { NextResponse } from "next/server";
import { getBuildId } from "@/lib/build-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Versión desplegada ahora. La consulta `AutoRefresh` antes de refrescar una
 * pantalla con algo escrito a medias: si cambió, el refresco recargaría la
 * página y lo borraría. Ruta `/api` y no Server Action: se pollea (su ID
 * cambiaría justo con el deploy que se quiere detectar).
 */
export async function GET() {
  return NextResponse.json({ buildId: getBuildId() }, { headers: { "Cache-Control": "no-store" } });
}
