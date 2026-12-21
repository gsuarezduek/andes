import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { parseBookingNumber, type BookingLookupResult } from "@/lib/command-palette";
import { formatDate } from "@/lib/datetime";
import { rentalStatusLabels } from "@/lib/labels";
import { vehicleDisplayName } from "@/lib/vehicle-ui";

export const runtime = "nodejs";

/**
 * Busca reservas por N° (`?n=1234`) para la paleta de comandos: el N° de la
 * orden de VikRentCar, sea la de la web (`wpBookingId`) o la de una reserva
 * manual publicada en la web (`webHold.wpOrderId`), igual que la lista de
 * Alquileres. Es una ruta y no una Server Action porque se llama mientras se
 * tipea y el ID de una acción cambia en cada deploy.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const n = parseBookingNumber(req.nextUrl.searchParams.get("n") ?? "");
  if (n == null) return NextResponse.json([]);

  const rentals = await prisma.rental.findMany({
    where: { OR: [{ wpBookingId: n }, { webHold: { wpOrderId: n } }] },
    orderBy: { startAt: "desc" },
    take: 5,
    select: {
      id: true,
      clientName: true,
      startAt: true,
      endAt: true,
      status: true,
      bookingModel: true,
      vehicle: { select: { name: true, brand: true, model: true, plate: true } },
    },
  });

  const results: BookingLookupResult[] = rentals.map((r) => {
    const car = r.vehicle ? `${vehicleDisplayName(r.vehicle)} · ${r.vehicle.plate}` : (r.bookingModel ?? "Sin auto");
    return {
      id: r.id,
      number: n,
      clientName: r.clientName,
      detail: `${car} · ${formatDate(r.startAt)} → ${formatDate(r.endAt)} · ${rentalStatusLabels[r.status]}`,
    };
  });

  return NextResponse.json(results, { headers: { "Cache-Control": "private, no-store" } });
}
