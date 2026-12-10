/**
 * Mensajes del cliente que no son texto ni adjunto (v175): ubicaciones,
 * contactos, botones y lo que WhatsApp no deja ver por la API (por ejemplo,
 * la ubicación en tiempo real). Se guardan como texto en el mensaje para que
 * el equipo y el bot los vean. Puro, sin `server-only`: lo usan el webhook,
 * el simulador y los tests.
 */

export type MetaLocation = { latitude?: number; longitude?: number; name?: string; address?: string; url?: string };

export const LOCATION_PREFIX = "📍 Ubicación";

const mapsUrl = (lat: number, lng: number) => `https://maps.google.com/?q=${lat},${lng}`;

/**
 * "📍 Ubicación: Hotel Diplomatic, Belgrano 1041, Mendoza — https://maps…".
 * Un pin sin nombre ni dirección lo dice, así el bot pide la dirección escrita.
 */
export function locationText(loc: MetaLocation): string {
  const where = [loc.name, loc.address].map((s) => s?.replace(/\s+/g, " ").trim()).filter(Boolean).join(", ");
  const hasCoords = typeof loc.latitude === "number" && typeof loc.longitude === "number";
  const link = hasCoords ? mapsUrl(loc.latitude!, loc.longitude!) : (loc.url ?? "");
  if (where) return `${LOCATION_PREFIX}: ${where}${link ? ` — ${link}` : ""}`;
  return `${LOCATION_PREFIX} (solo el pin, sin dirección escrita)${link ? `: ${link}` : ""}`;
}

/** Ubicación en tiempo real y otros tipos que la API de WhatsApp no entrega. */
export const UNSUPPORTED_TEXT =
  "📍 [El cliente mandó algo que WhatsApp no deja ver por acá, por ejemplo una ubicación en tiempo real. Pedile la dirección escrita.]";

export type MetaContact = { name?: { formatted_name?: string }; phones?: { phone?: string }[] };

export function contactsText(contacts: MetaContact[]): string {
  const list = contacts
    .map((c) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" "))
    .filter(Boolean);
  return `👤 Contacto: ${list.join("; ") || "sin datos"}`;
}
