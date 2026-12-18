import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { keyToDate } from "@/lib/rooms/dates";
import { AUTO_JURISDICTION_KEYS } from "@/lib/traffic-fines/jurisdictions";
import { monthKeyOf } from "@/lib/traffic-fines/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ¿Hay una consulta automática de este mes corriendo? (la pantalla Multas lo pollea mientras tanto). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  const month = keyToDate(monthKeyOf(formatDateInput(new Date())));
  const checks = await prisma.trafficFineCheck.findMany({
    where: { month, jurisdiction: { in: [...AUTO_JURISDICTION_KEYS] } },
    select: { jurisdiction: true, state: true, foundCount: true, startedAt: true, finishedAt: true },
  });
  return NextResponse.json({ running: checks.some((c) => c.state === "running"), checks });
}
