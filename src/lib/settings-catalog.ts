/**
 * Las pantallas de Configuración, agrupadas por sección (v234). Una sola lista
 * para la página `/settings` y para la paleta de comandos, así los nombres no
 * se desincronizan. Pura, sin React: el ícono va por nombre y lo dibuja
 * `components/settings/settings-icon.tsx`.
 *
 * Una pantalla nueva de Configuración se suma acá (y aparece sola en los dos
 * lugares). Todas son solo para administradores (`requireAdmin`).
 */

export type SettingsIconName =
  | "checklist"
  | "calendar"
  | "card"
  | "tag"
  | "document"
  | "bed"
  | "handshake"
  | "mail"
  | "chat"
  | "bot"
  | "users"
  | "key"
  | "sparkles"
  | "cloud";

export type SettingsItem = {
  id: string;
  href: string;
  /** Mismo texto que el título de la pantalla; se entiende solo, también fuera de su sección (en la paleta). */
  title: string;
  /** Una línea corta. */
  description: string;
  icon: SettingsIconName;
  /** Sinónimos para la paleta de comandos. */
  keywords: string[];
};

export type SettingsSection = { title: string; items: SettingsItem[] };

export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    title: "Alquileres",
    items: [
      {
        id: "settings-general",
        href: "/settings/general",
        title: "Condiciones y checklist",
        description: "Precios precargados y checklist.",
        icon: "checklist",
        keywords: ["condiciones", "precios", "franquicia", "km", "nafta", "checklist", "entrega", "devolucion", "alquiler largo", "descuento", "seguro", "service"],
      },
      {
        id: "settings-calendar",
        href: "/settings/calendar",
        title: "Calendario",
        description: "Orden de los autos en la grilla.",
        icon: "calendar",
        keywords: ["orden", "autos", "grilla", "flota"],
      },
    ],
  },
  {
    title: "Dinero",
    items: [
      {
        id: "settings-payment-methods",
        href: "/settings/payment-methods",
        title: "Medios de pago",
        description: "Cuentas, recargos y descuentos.",
        icon: "card",
        keywords: ["cuentas", "comision", "recargo", "descuento", "efectivo", "tarjeta", "cbu", "alias"],
      },
      {
        id: "settings-expense-categories",
        href: "/settings/expense-categories",
        title: "Categorías de gasto",
        description: "Para clasificar los egresos de Caja.",
        icon: "tag",
        keywords: ["egresos", "gastos", "caja"],
      },
    ],
  },
  {
    title: "Contratos y condiciones",
    items: [
      {
        id: "settings-contract",
        href: "/settings/contract",
        title: "Contrato de alquiler",
        description: "Lo que firma el cliente.",
        icon: "document",
        keywords: ["condiciones generales", "clausulas", "legal", "firma", "acta"],
      },
      {
        id: "settings-room-contract",
        href: "/settings/room-contract",
        title: "Condiciones de habitaciones",
        description: "Lo que firma el huésped.",
        icon: "bed",
        keywords: ["hospedaje", "huesped", "ficha de ingreso", "check-in", "clausulas"],
      },
      {
        id: "settings-owner-contract",
        href: "/settings/owner-contract",
        title: "Contrato de cesión",
        description: "Con los dueños de autos de terceros.",
        icon: "handshake",
        keywords: ["terceros", "propietario", "dueño", "titular", "clausulas"],
      },
    ],
  },
  {
    title: "Comunicación",
    items: [
      {
        id: "settings-emails",
        href: "/settings/emails",
        title: "Correos electrónicos",
        description: "Destinatarios, remitente y textos.",
        icon: "mail",
        keywords: ["mails", "resend", "acta", "informe mensual", "destinatarios", "remitente"],
      },
      {
        id: "settings-whatsapp",
        href: "/settings/whatsapp",
        title: "Cuenta de WhatsApp",
        description: "Chakra, webhook y plantillas.",
        icon: "chat",
        keywords: ["chakra", "webhook", "plantillas"],
      },
      {
        id: "settings-whatsapp-bot",
        href: "/settings/whatsapp/bot",
        title: "Bot de WhatsApp",
        description: "Personalidad, políticas y ejemplos.",
        icon: "bot",
        keywords: ["ia", "entrenar", "prompt", "documentos", "politicas", "ejemplos", "probar", "modelo"],
      },
    ],
  },
  {
    title: "Equipo y accesos",
    items: [
      {
        id: "users",
        href: "/users",
        title: "Usuarios",
        description: "Altas, roles y accesos del equipo.",
        icon: "users",
        keywords: ["empleados", "logins", "historial", "roles", "permisos"],
      },
      {
        id: "settings-api-tokens",
        href: "/settings/api-tokens",
        title: "Acceso para agentes",
        description: "Tokens de API y MCP.",
        icon: "key",
        keywords: ["token", "mcp", "api", "rutinas", "claude", "grok", "agente", "integracion"],
      },
    ],
  },
  {
    title: "Uso y costos",
    items: [
      {
        id: "settings-ai-usage",
        href: "/settings/ai-usage",
        title: "Consumo de IA",
        description: "Tokens, costo estimado por mes y clave de la API.",
        icon: "sparkles",
        keywords: ["tokens", "costo", "claude", "anthropic", "bot", "gasto", "ia", "clave", "api key"],
      },
      {
        id: "settings-cloud",
        href: "/settings/cloud",
        title: "Nube",
        description: "Espacio de la base y los archivos.",
        icon: "cloud",
        keywords: ["espacio", "r2", "base de datos", "archivos", "almacenamiento"],
      },
    ],
  },
];

export const SETTINGS_ITEMS: SettingsItem[] = SETTINGS_SECTIONS.flatMap((s) => s.items);

/** La pantalla de Configuración que corresponde a una ruta: la de href más largo que la contiene (`/settings/cloud/cleanup` → Nube). */
export function activeSettingsHref(pathname: string): string | null {
  let best: string | null = null;
  for (const item of SETTINGS_ITEMS) {
    if ((pathname === item.href || pathname.startsWith(`${item.href}/`)) && item.href.length > (best?.length ?? 0)) {
      best = item.href;
    }
  }
  return best;
}
