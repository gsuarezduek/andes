import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

/**
 * Número que sube cada vez que entra un mensaje de WhatsApp — lo pollea el
 * aviso de sonido (`WhatsappSoundNotifier`) cada 10s. Es la suma de la fecha
 * del último entrante de cada chat (v303), no la cantidad de mensajes: contar
 * recorría toda la tabla, que crece siempre. Suma y no máximo a propósito: un
 * mensaje que llega con demora (con hora anterior al último de otro chat)
 * también la cambia. El campo se sigue llamando `count` por las pestañas
 * abiertas antes del deploy.
 *
 * Es una ruta y no un Server Action a propósito: el ID de un Server Action cambia en cada deploy, y una pestaña
 * abierta antes del deploy quedaba llamando a un ID inexistente para siempre
 * ("Failed to find Server Action" repetido en el log, y sin sonido). La URL de
 * una ruta no cambia entre builds.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const [row] = await prisma.$queryRaw<{ mark: number }[]>`
    SELECT COALESCE(SUM(EXTRACT(EPOCH FROM last_inbound_at)), 0)::float8 AS mark FROM whatsapp_conversations`;
  return NextResponse.json({ count: row.mark });
}
