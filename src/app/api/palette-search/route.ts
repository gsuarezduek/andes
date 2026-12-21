import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import {
  orderLookupRentals,
  parsePaletteLookup,
  type BookingLookupResult,
  type ChatLookupResult,
  type PaletteLookup,
  type PaletteSearchResponse,
} from "@/lib/command-palette";
import { formatDate } from "@/lib/datetime";
import { rentalStatusLabels } from "@/lib/labels";
import { vehicleDisplayName } from "@/lib/vehicle-ui";
import { statusInfo } from "@/lib/whatsapp/categories";
import { escapeLike } from "@/lib/whatsapp/inbox-search-query";

export const runtime = "nodejs";

/** Resultados de cada tipo que se muestran en la paleta. */
const MAX_RESULTS = 6;
/** Candidatas por nombre antes de ordenar (en curso y próximas primero). */
const MAX_CLIENT_CANDIDATES = 60;

const EMPTY: PaletteSearchResponse = { rentals: [], chats: [] };

/**
 * Búsqueda de la paleta de comandos (`?q=`), según lo que se tipeó
 * (`parsePaletteLookup`):
 * - Un N° de reserva (v262): el de la orden de VikRentCar, sea la de la web
 *   (`wpBookingId`) o la de una reserva manual publicada en la web
 *   (`webHold.wpOrderId`), igual que la lista de Alquileres.
 * - Un nombre (v263): el del cliente de la reserva, sin mayúsculas ni tildes
 *   (`andes_search_fold`, la función del buscador de WhatsApp) y con cada
 *   palabra en cualquier orden.
 * - Un teléfono (v265): los chats de WhatsApp con ese número, con el mismo
 *   criterio que el buscador de la bandeja (dígitos o los últimos 7).
 * Es una ruta y no una Server Action porque se llama mientras se tipea y el ID
 * de una acción cambia en cada deploy.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const lookup = parsePaletteLookup(req.nextUrl.searchParams.get("q") ?? "");
  if (!lookup) return NextResponse.json(EMPTY);

  const [rentals, chats] = await Promise.all([findRentals(lookup), findChats(lookup)]);
  const body: PaletteSearchResponse = { rentals, chats };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}

async function findRentals(lookup: PaletteLookup): Promise<BookingLookupResult[]> {
  let where: Prisma.RentalWhereInput;
  if (lookup.number != null) {
    where = { OR: [{ wpBookingId: lookup.number }, { webHold: { wpOrderId: lookup.number } }] };
  } else if (lookup.clientTerms) {
    // Prisma no sabe comparar sin tildes: los ids salen de SQL y el resto, de Prisma.
    const conditions = lookup.clientTerms.map(
      (term) => Prisma.sql`andes_search_fold(client_name) LIKE andes_search_fold(${`%${escapeLike(term)}%`})`,
    );
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM rentals
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY start_at DESC
      LIMIT ${MAX_CLIENT_CANDIDATES}`;
    if (rows.length === 0) return [];
    where = { id: { in: rows.map((r) => r.id) } };
  } else {
    return [];
  }

  const rentals = await prisma.rental.findMany({
    where,
    orderBy: { startAt: "desc" },
    take: lookup.clientTerms ? MAX_CLIENT_CANDIDATES : MAX_RESULTS,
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

  const ordered = lookup.clientTerms ? orderLookupRentals(rentals, new Date()) : rentals;
  return ordered.slice(0, MAX_RESULTS).map((r) => {
    const car = r.vehicle ? `${vehicleDisplayName(r.vehicle)} · ${r.vehicle.plate}` : (r.bookingModel ?? "Sin auto");
    return {
      id: r.id,
      number: r.wpBookingId ?? r.webHold?.wpOrderId ?? null,
      clientName: r.clientName,
      detail: `${car} · ${formatDate(r.startAt)} → ${formatDate(r.endAt)} · ${rentalStatusLabels[r.status]}`,
    };
  });
}

async function findChats(lookup: PaletteLookup): Promise<ChatLookupResult[]> {
  if (!lookup.phone) return [];
  const like = `%${lookup.phone.digits}%`;
  const suffix = lookup.phone.suffix ? `%${lookup.phone.suffix}` : null;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM whatsapp_conversations
    WHERE regexp_replace(phone_e164, '[^0-9]', '', 'g') LIKE ${like}
      OR (${suffix}::text IS NOT NULL AND regexp_replace(phone_e164, '[^0-9]', '', 'g') LIKE ${suffix}::text)
    ORDER BY last_message_at DESC NULLS LAST
    LIMIT ${MAX_RESULTS}`;
  if (rows.length === 0) return [];

  const chats = await prisma.whatsAppConversation.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: {
      id: true,
      phoneE164: true,
      status: true,
      archivedAt: true,
      lastMessageAt: true,
      customer: { select: { name: true } },
    },
  });
  const byId = new Map(chats.map((c) => [c.id, c]));
  return rows.flatMap((row) => {
    const c = byId.get(row.id);
    if (!c) return [];
    const parts = [
      c.archivedAt ? "Cerrada" : statusInfo(c.status).label,
      c.lastMessageAt ? `último mensaje ${formatDate(c.lastMessageAt)}` : null,
    ];
    return [
      {
        id: c.id,
        name: c.customer?.name?.trim() || null,
        phone: c.phoneE164,
        detail: parts.filter(Boolean).join(" · "),
      },
    ];
  });
}
