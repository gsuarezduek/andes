import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { hasAdminAccess, hasFinanceAccess } from "@/lib/user-permissions";
import { getGuarantees } from "@/lib/cash";
import { csvResponse } from "@/lib/csv";
import {
  GUARANTEE_CSV_HEADER,
  guaranteeCsvRows,
  isGuaranteeInPeriod,
  parseGuaranteeExportQuery,
} from "@/lib/guarantee-filter";

export const runtime = "nodejs";

/**
 * Exporta las garantías (activas y resueltas) como CSV (v164). Acceso admin,
 * como el resto de los CSV (la pestaña la ve cualquier rol); las de cuentas
 * "Solo Finanzas" solo para quien las ve. Mismo filtro que la pantalla (`guarantee-filter.ts`):
 * ?from=YYYY-MM-DD&to=YYYY-MM-DD&basis=taken|resolved (sin fechas = todo).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasAdminAccess(user.role)) return NextResponse.json({ error: "no autorizado" }, { status: 403 });

  const { period, basis } = parseGuaranteeExportQuery(req.nextUrl.searchParams);
  const guarantees = await getGuarantees(hasFinanceAccess(user.role, user.owner));
  const list = [...guarantees.active, ...guarantees.history].filter((g) => isGuaranteeInPeriod(g, period, basis));

  const suffix =
    period.kind === "range" ? `-${basis === "resolved" ? "resueltas" : "tomadas"}-${period.from || "inicio"}_${period.to || "hoy"}` : "";
  return csvResponse([GUARANTEE_CSV_HEADER, ...guaranteeCsvRows(list)], `garantias${suffix}`);
}
