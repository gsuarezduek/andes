import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { formatDateInput } from "@/lib/datetime";
import { keyToDate } from "@/lib/rooms/dates";
import { monthKeyOf } from "@/lib/traffic-fines/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Estado de la consulta automática de Ciudad de este mes (la pantalla Multas lo pollea mientras corre). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  const month = keyToDate(monthKeyOf(formatDateInput(new Date())));
  const check = await prisma.trafficFineCheck.findUnique({
    where: { month_jurisdiction: { month, jurisdiction: "ciudad" } },
    select: { state: true, foundCount: true, startedAt: true, finishedAt: true },
  });
  return NextResponse.json({ check });
}
