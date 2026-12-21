import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { getPricingPublishStatus } from "@/lib/usd-pricing/publish-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Estado de «Publicar en la web» de los precios en USD (v268). La pantalla lo
 * consulta cada pocos segundos mientras hay una publicación en curso: es una
 * ruta y no una Server Action porque el ID de una acción cambia en cada deploy.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  return NextResponse.json(await getPricingPublishStatus(), { headers: { "Cache-Control": "no-store" } });
}
