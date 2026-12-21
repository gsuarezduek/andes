/**
 * Paleta de comandos (Ctrl/⌘ + K): catálogo de destinos y filtrado. Lógica pura,
 * sin React — la UI vive en `components/nav/command-palette.tsx`.
 *
 * Las rutas que hacen `requireAdmin` se marcan `adminOnly` para no ofrecerle a
 * un empleado un destino que lo rebotaría. La guarda real sigue estando en la
 * página; esto es solo no mostrar lo que no puede usar.
 */

import { SETTINGS_ITEMS } from "@/lib/settings-catalog";
import { phoneQuery, type PhoneQuery } from "@/lib/whatsapp/inbox-search-query";

export type CommandGroup = "Ir a" | "Crear" | "Configuración" | "Reserva" | "WhatsApp";

export type Command = {
  id: string;
  label: string;
  href: string;
  group: CommandGroup;
  /** Sinónimos para encontrarlo escribiendo otra palabra ("plata" → Caja). */
  keywords?: string[];
  adminOnly?: boolean;
  /** Segunda línea de un resultado buscado (reserva: auto, fechas, estado; chat: estado). */
  detail?: string;
};

const COMMANDS: Command[] = [
  { id: "home", label: "Inicio", href: "/", group: "Ir a", keywords: ["home", "dashboard", "hoy", "alertas"] },
  { id: "rentals", label: "Alquileres", href: "/rentals", group: "Ir a", keywords: ["reservas", "entregas", "devoluciones"] },
  { id: "whatsapp", label: "WhatsApp", href: "/whatsapp", group: "Ir a", keywords: ["chat", "mensajes", "clientes", "inbox"] },
  { id: "whatsapp-metrics", label: "Métricas de WhatsApp", href: "/whatsapp/metricas", group: "Ir a", keywords: ["conversion", "respuesta", "canal", "consultas perdidas"], adminOnly: true },
  { id: "calendar", label: "Calendario", href: "/calendar", group: "Ir a", keywords: ["agenda", "timeline", "gantt", "disponibilidad"] },
  { id: "vehicles", label: "Vehículos", href: "/vehicles", group: "Ir a", keywords: ["autos", "flota", "patente", "service"] },
  { id: "third-party-vehicles", label: "Terceros", href: "/third-party-vehicles", group: "Ir a", keywords: ["vehiculos de terceros", "autos de terceros", "titular"] },
  { id: "permits", label: "Permisos", href: "/permits", group: "Ir a", keywords: ["contrato", "formulario", "arca", "permiso de circulacion"] },
  { id: "fines", label: "Multas", href: "/fines", group: "Ir a", keywords: ["multa", "multas", "infracción", "infracciones", "fotomulta", "tránsito", "acta", "juzgado"] },
  { id: "rooms", label: "Habitaciones", href: "/rooms", group: "Ir a", keywords: ["airbnb", "booking", "temporario", "hospedaje", "cuarto"] },
  { id: "caja", label: "Caja", href: "/caja", group: "Ir a", keywords: ["plata", "cobros", "pagos", "ingresos", "egresos", "saldos", "garantias", "proveedores", "asociados"] },
  { id: "caja-checks", label: "Cheques diferidos pendientes", href: "/caja/cheques", group: "Ir a", keywords: ["cheque", "cheques", "diferido", "debito", "débito", "banco", "cuotas", "pendientes"], adminOnly: true },
  { id: "caja-change-requests", label: "Historial de pedidos de cambio de Caja", href: "/caja/pedidos-cambio", group: "Ir a", keywords: ["pedidos", "cambios", "aprobados", "rechazados", "quien aprobo", "historial", "empleados", "edicion"], adminOnly: true },
  { id: "caja-cash-discount", label: "Descuento en efectivo sin marcar", href: "/caja/descuento-efectivo", group: "Ir a", keywords: ["efectivo", "descuento", "10%", "saldo pendiente", "corregir pagos"], adminOnly: true },
  { id: "tasks", label: "Tareas", href: "/tasks", group: "Ir a", keywords: ["pendientes", "todo"] },
  { id: "reports", label: "Reportes", href: "/reports", group: "Ir a", keywords: ["estadisticas", "ocupacion", "ingresos", "metricas"], adminOnly: true },
  { id: "rates", label: "Tarifas de la web", href: "/rates", group: "Ir a", keywords: ["precios", "tarifas", "temporadas", "vikrentcar", "web", "cuanto sale"] },
  { id: "usd-prices", label: "Precios en USD", href: "/rates/prices", group: "Ir a", keywords: ["precios", "dolares", "usd", "temporada alta", "temporada baja", "fin de semana largo", "feriados", "dolar blue", "cotizacion", "publicar", "vikrentcar"] },
  { id: "competitor-prices", label: "Precios de la competencia", href: "/competitor-prices", group: "Ir a", keywords: ["competencia", "competidores", "tarifas", "comparar"] },
  { id: "competitor-overview", label: "Panorama de la competencia (heatmap y tendencia)", href: "/competitor-prices/overview", group: "Ir a", keywords: ["competencia", "panorama", "heatmap", "tendencia", "gráfico", "temporada alta"] },
  { id: "competitor-alerts", label: "Alertas de precios de la competencia", href: "/competitor-prices/alerts", group: "Ir a", keywords: ["competencia", "alertas", "avisos", "más baratos", "más caros", "disponibilidad"] },
  { id: "competitor-alerts-settings", label: "Configurar alertas de la competencia", href: "/competitor-prices/alerts/settings", group: "Ir a", keywords: ["competencia", "alertas", "umbral", "configuración"] },
  { id: "competitor-prices-load", label: "Cargar precios de la competencia", href: "/competitor-prices/load", group: "Crear", keywords: ["competencia", "cotización", "cotizaciones", "precios"] },
  { id: "gps", label: "GPS", href: "/gps", group: "Ir a", keywords: ["dispositivos", "rastreo"] },
  { id: "horarios", label: "Horarios", href: "/horarios", group: "Ir a", keywords: ["turnos", "equipo", "guardia"] },
  { id: "access", label: "Accesos", href: "/access", group: "Ir a", keywords: ["contraseñas", "passwords", "credenciales", "usuarios"] },
  { id: "sync", label: "Sincronización", href: "/sync", group: "Ir a", keywords: ["vikrentcar", "wordpress", "importar", "flota"] },
  { id: "profile", label: "Perfil", href: "/profile", group: "Ir a", keywords: ["contraseña", "cuenta"] },

  { id: "new-rental", label: "Nueva reserva", href: "/rentals/new", group: "Crear", keywords: ["alquiler manual", "agregar"] },
  { id: "new-vehicle", label: "Nuevo vehículo", href: "/vehicles/new", group: "Crear", keywords: ["auto", "agregar"], adminOnly: true },
  { id: "new-third-party-vehicle", label: "Nuevo vehículo de tercero", href: "/third-party-vehicles/new", group: "Crear", keywords: ["auto", "agregar", "titular"], adminOnly: true },
  { id: "new-room", label: "Nueva habitación", href: "/rooms/new", group: "Crear", keywords: ["airbnb", "booking", "agregar"], adminOnly: true },
  { id: "vehicle-qr", label: "Hoja de QR de la flota", href: "/vehicles/qr", group: "Crear", keywords: ["imprimir", "codigos"], adminOnly: true },
  { id: "new-user", label: "Nuevo usuario", href: "/users/new", group: "Crear", keywords: ["empleado", "administrador", "alta"], adminOnly: true },

  { id: "settings", label: "Configuración", href: "/settings", group: "Configuración", keywords: ["ajustes"], adminOnly: true },
  // Las pantallas de Configuración salen de la misma lista que la página (v234).
  ...SETTINGS_ITEMS.map(
    (item): Command => ({ id: item.id, label: item.title, href: item.href, group: "Configuración", keywords: item.keywords, adminOnly: true }),
  ),
  { id: "settings-cloud-cleanup", label: "Limpiar archivos de la nube", href: "/settings/cloud/cleanup", group: "Configuración", keywords: ["comprimir", "eliminar", "descargar", "fotos"], adminOnly: true },
];

export function getCommands(isAdmin: boolean): Command[] {
  return COMMANDS.filter((c) => isAdmin || !c.adminOnly);
}

/** Minúsculas y sin tildes: "Vehiculos" encuentra "Vehículos". */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Puntaje de un comando para una consulta (0 = no matchea). Todos los términos
 * tienen que aparecer en alguna parte (etiqueta, sinónimos o grupo); el título
 * pesa más que un sinónimo, y empezar con el término más que contenerlo.
 */
function score(command: Command, terms: string[]): number {
  const label = normalizeSearch(command.label);
  const labelWords = label.split(/\s+/);
  const keywords = (command.keywords ?? []).map(normalizeSearch);
  const group = normalizeSearch(command.group);

  let total = 0;
  for (const term of terms) {
    if (label.startsWith(term)) total += 100;
    else if (labelWords.some((w) => w.startsWith(term))) total += 80;
    else if (label.includes(term)) total += 50;
    else if (keywords.some((k) => k.startsWith(term))) total += 30;
    else if (keywords.some((k) => k.includes(term))) total += 20;
    else if (group.includes(term)) total += 5;
    else return 0;
  }
  return total;
}

/**
 * Filtra y ordena por relevancia; sin consulta devuelve el catálogo tal cual
 * (el orden de `COMMANDS` es el de uso habitual). A igual puntaje se conserva
 * el orden del catálogo.
 */
export function filterCommands(commands: Command[], query: string): Command[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return commands;

  return commands
    .map((command, index) => ({ command, index, s: score(command, terms) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map((r) => r.command);
}

/** Tope de un Int de Postgres: más grande no puede ser un N° de orden. */
const MAX_BOOKING_NUMBER = 2_147_483_647;

/**
 * Si la consulta es un N° de reserva ("1234", "#1234", "reserva 1234",
 * "orden 1234", "n° 1234"), lo devuelve; si no, null. Es el N° de la orden de
 * VikRentCar, el mismo que busca la lista de Alquileres (v246).
 */
export function parseBookingNumber(query: string): number | null {
  const match = /^(?:(?:reserva|orden|n[°º]?|nro\.?)\s*)?#?\s*(\d{1,10})$/.exec(normalizeSearch(query));
  if (!match) return null;
  const n = Number(match[1]);
  return n > 0 && n <= MAX_BOOKING_NUMBER ? n : null;
}

/** Letras mínimas para buscar reservas por nombre del cliente. */
export const CLIENT_SEARCH_MIN = 3;
/** Dígitos mínimos para buscar chats de WhatsApp por teléfono. */
export const PHONE_SEARCH_MIN_DIGITS = 6;

/**
 * Qué buscar en el servidor para lo tipeado en la paleta. Puede ser más de una
 * cosa: «2615551234» es a la vez un N° de reserva posible y un teléfono.
 */
export type PaletteLookup = {
  /** N° de reserva (v262). */
  number: number | null;
  /** Teléfono: chats de WhatsApp (v265) y reservas (v266), con las reglas de la bandeja. */
  phone: PhoneQuery | null;
  /** Nombre del cliente de una reserva, por palabra (v263). */
  clientTerms: string[] | null;
};

/**
 * - Un N° de reserva busca por número; si además tiene `PHONE_SEARCH_MIN_DIGITS`
 *   dígitos, también por teléfono.
 * - Lo que parece un teléfono («+54 9 261 555-1234», «0261 15 555 1234») busca
 *   chats y reservas con ese número.
 * - Otro texto de `CLIENT_SEARCH_MIN` letras o más busca por nombre del
 *   cliente, cada palabra en cualquier orden («perez juan» → Juan Pérez).
 * Null = no consultar al servidor.
 */
export function parsePaletteLookup(query: string): PaletteLookup | null {
  const number = parseBookingNumber(query);
  const rawPhone = phoneQuery(query);
  const phone = rawPhone && rawPhone.digits.length >= PHONE_SEARCH_MIN_DIGITS ? rawPhone : null;
  if (number != null || phone) return { number, phone, clientTerms: null };
  // Algo con forma de número que no alcanza para ninguna de las dos no es un nombre.
  if (rawPhone) return null;
  const text = normalizeSearch(query);
  if (text.replace(/\s+/g, "").length < CLIENT_SEARCH_MIN) return null;
  return { number: null, phone: null, clientTerms: text.split(/\s+/).filter(Boolean).slice(0, 5) };
}

/** Clave estable de una búsqueda: para no repetirla y descartar respuestas viejas. */
export function paletteLookupKey(lookup: PaletteLookup): string {
  return [lookup.number ?? "", lookup.phone?.digits ?? "", lookup.clientTerms?.join(" ") ?? ""].join("|");
}

/** Cada reserva encontrada por `GET /api/palette-search`. */
export type BookingLookupResult = {
  id: string;
  /** N° de la orden de VikRentCar; null en una manual que no está en la web. */
  number: number | null;
  clientName: string;
  detail: string;
};

export function bookingLookupCommand(r: BookingLookupResult): Command {
  return {
    id: `rental-${r.id}`,
    label: r.number != null ? `Reserva #${r.number} · ${r.clientName}` : `Reserva · ${r.clientName}`,
    href: `/rentals/${r.id}`,
    group: "Reserva",
    detail: r.detail,
  };
}

/** Cada chat de WhatsApp encontrado por teléfono en `GET /api/palette-search`. */
export type ChatLookupResult = {
  id: string;
  /** Nombre del cliente del chat; null si no se sabe. */
  name: string | null;
  phone: string;
  detail: string;
};

export function chatLookupCommand(c: ChatLookupResult): Command {
  return {
    id: `chat-${c.id}`,
    label: c.name ? `${c.name} · ${c.phone}` : c.phone,
    href: `/whatsapp/${c.id}`,
    group: "WhatsApp",
    detail: c.detail,
  };
}

export type PaletteSearchResponse = {
  /** Por N° de reserva o por nombre del cliente. */
  rentals: BookingLookupResult[];
  /** Chats de WhatsApp por teléfono (v265). */
  chats: ChatLookupResult[];
  /** Reservas por el teléfono del cliente (v266), sin repetir las de `rentals`. */
  phoneRentals: BookingLookupResult[];
};

/**
 * Orden de las reservas encontradas por nombre: primero las que están en
 * curso, después las próximas (la más cercana primero) y al final las
 * pasadas o canceladas (la más nueva primero).
 */
export function orderLookupRentals<T extends { status: string; startAt: Date; endAt: Date }>(
  rentals: T[],
  now: Date,
): T[] {
  const bucket = (r: T) => {
    if (r.status === "active") return 0;
    if (r.status !== "cancelled" && r.status !== "finished" && r.endAt >= now) return 1;
    return 2;
  };
  return [...rentals].sort((a, b) => {
    const diff = bucket(a) - bucket(b);
    if (diff !== 0) return diff;
    return bucket(a) === 1
      ? a.startAt.getTime() - b.startAt.getTime()
      : b.startAt.getTime() - a.startAt.getTime();
  });
}
