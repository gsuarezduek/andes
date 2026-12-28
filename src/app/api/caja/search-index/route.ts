import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { getCashSearchIndex } from "@/lib/cash";

export const runtime = "nodejs";

/**
 * Movimientos recientes para el buscador de Caja (v302). Se piden al tocar el
 * cuadro, no con la página: eran más de la mitad de lo que bajaba cada carga.
 * Mismo acceso que la pantalla: un empleado no recibe los egresos de un admin
 * y las cuentas «Solo Finanzas» salen solo para quien las ve.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const rows = await getCashSearchIndex(hasAdminAccess(user.role), hasFinanceAccess(user.role, user.owner));
  return NextResponse.json({ rows }, { headers: { "Cache-Control": "no-store" } });
}
