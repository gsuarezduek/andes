import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import {
  orderLookupRentals,
  parseRentalLookup,
  type BookingLookupResult,
  type RentalLookupQuery,
} from "@/lib/command-palette";
import { formatDate } from "@/lib/datetime";
import { rentalStatusLabels } from "@/lib/labels";
import { vehicleDisplayName } from "@/lib/vehicle-ui";
import { escapeLike } from "@/lib/whatsapp/inbox-search-query";

export const runtime = "nodejs";

/** Reservas que se muestran en la paleta por búsqueda. */
const MAX_RESULTS = 6;
/** Candidatas por nombre antes de ordenar (en curso y próximas primero). */
const MAX_CLIENT_CANDIDATES = 60;

/**
 * Busca reservas para la paleta de comandos (`?q=`):
 * - Un N° (v262): el de la orden de VikRentCar, sea la de la web
 *   (`wpBookingId`) o la de una reserva manual publicada en la web
 *   (`webHold.wpOrderId`), igual que la lista de Alquileres.
 * - Otro texto (v263): el nombre del cliente, sin mayúsculas ni tildes
 *   (`andes_search_fold`, la función del buscador de WhatsApp) y con cada
 *   palabra en cualquier orden.
 * Es una ruta y no una Server Action porque se llama mientras se tipea y el ID
 * de una acción cambia en cada deploy.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const params = req.nextUrl.searchParams;
  const lookup = parseRentalLookup(params.get("q") ?? params.get("n") ?? "");
  if (!lookup) return NextResponse.json([]);

  const rentals = await prisma.rental.findMany({
    where: await lookupWhere(lookup),
    orderBy: { startAt: "desc" },
    take: lookup.kind === "number" ? MAX_RESULTS : MAX_CLIENT_CANDIDATES,
    select: {
      id: true,
      clientName: true,
      startAt: true,
      endAt: true,
      status: true,
      bookingModel: true,
      wpBookingId: true,
      webHold: { select: { wpOrderId: true } },
      vehicle: { select: { name: true, brand: true, model: true, plate: true } },
    },
  });

  const ordered = lookup.kind === "client" ? orderLookupRentals(rentals, new Date()) : rentals;
  const results: BookingLookupResult[] = ordered.slice(0, MAX_RESULTS).map((r) => {
    const car = r.vehicle ? `${vehicleDisplayName(r.vehicle)} · ${r.vehicle.plate}` : (r.bookingModel ?? "Sin auto");
    return {
      id: r.id,
      number: r.wpBookingId ?? r.webHold?.wpOrderId ?? null,
      clientName: r.clientName,
      detail: `${car} · ${formatDate(r.startAt)} → ${formatDate(r.endAt)} · ${rentalStatusLabels[r.status]}`,
    };
  });

  return NextResponse.json(results, { headers: { "Cache-Control": "private, no-store" } });
}

async function lookupWhere(lookup: RentalLookupQuery): Promise<Prisma.RentalWhereInput> {
  if (lookup.kind === "number") {
    return { OR: [{ wpBookingId: lookup.number }, { webHold: { wpOrderId: lookup.number } }] };
  }
  // Prisma no sabe comparar sin tildes: los ids salen de SQL y el resto, de Prisma.
  const conditions = lookup.terms.map(
    (term) => Prisma.sql`andes_search_fold(client_name) LIKE andes_search_fold(${`%${escapeLike(term)}%`})`,
  );
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM rentals
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY start_at DESC
    LIMIT ${MAX_CLIENT_CANDIDATES}`;
  return { id: { in: rows.map((r) => r.id) } };
}
