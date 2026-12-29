/**
 * Estado de cada pantalla de Configuración y lo que falta configurar (v235).
 * Puro: recibe los datos ya consultados (`settings-overview-server.ts`) y
 * decide qué mostrar, así se puede testear sin base.
 *
 * Un aviso de «falta configurar» es solo algo que hace que una parte de
 * Andes no funcione (o funcione a medias), no una sugerencia.
 */
import { formatBytes } from "@/lib/format-bytes";
import { formatUsd, llmModelLabel } from "@/lib/llm-usage/pricing";

export type SettingsFacts = {
  checklistItems: number | null;
  paymentMethods: number | null;
  /** Nombres de las cuentas propias activas (sin efectivo ni Bitcoin) sin CBU/CVU ni alias y sin la marca «No usa CBU/alias». */
  ownAccountsWithoutReference: string[] | null;
  expenseCategories: number | null;
  contractVersions: number | null;
  roomContractVersions: number | null;
  ownerContractVersions: number | null;
  email: { hasResendKey: boolean; hasAdminEmail: boolean; hasFrom: boolean } | null;
  whatsapp: { connected: boolean; hasWebhookSecret: boolean } | null;
  bot: { enabled: boolean; model: string; depositPercent: number | null } | null;
  hasLlm: boolean;
  activeUsers: number | null;
  activeApiTokens: number | null;
  aiCostThisMonth: number | null;
};

/** Lo que ocupa la nube: va aparte porque recorrer R2 tarda segundos (v303). */
export type CloudFacts = {
  /** Archivos en R2 (null si no hay R2 o no se pudo consultar). */
  fileBytes: number | null;
  fileLimitBytes: number;
  databaseBytes: number | null;
};

export type SettingsStatusTone = "ok" | "warn" | "muted";
export type SettingsStatus = { text: string; tone: SettingsStatusTone };
export type SettingsPending = { text: string; href: string };

export type SettingsOverview = {
  /** Por id de `SETTINGS_ITEMS`. Sin entrada = no se muestra nada. */
  status: Record<string, SettingsStatus>;
  pendings: SettingsPending[];
};

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("es-AR")} ${n === 1 ? one : many}`;
}

/** "A", "A y B", "A, B y C"; más de 5, los primeros y "y N más". */
function joinNames(names: string[]): string {
  const shown = names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} más`] : names;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} y ${shown.at(-1)}`;
}

function versionStatus(versions: number | null): SettingsStatus | null {
  if (versions == null) return null;
  return versions === 0 ? { text: "Texto original", tone: "muted" } : { text: `Versión ${versions}`, tone: "muted" };
}

export function buildSettingsOverview(f: SettingsFacts): SettingsOverview {
  const status: Record<string, SettingsStatus> = {};
  const pendings: SettingsPending[] = [];
  const set = (id: string, s: SettingsStatus | null) => {
    if (s) status[id] = s;
  };

  // Alquileres
  if (f.checklistItems != null) set("settings-general", { text: plural(f.checklistItems, "ítem", "ítems"), tone: "muted" });

  // Dinero
  if (f.paymentMethods != null) set("settings-payment-methods", { text: plural(f.paymentMethods, "activo", "activos"), tone: "muted" });
  const noRef = f.ownAccountsWithoutReference ?? [];
  if (noRef.length > 0) {
    set("settings-payment-methods", { text: plural(noRef.length, "sin CBU/alias", "sin CBU/alias"), tone: "warn" });
    pendings.push({
      text:
        `${noRef.length === 1 ? "Sin CBU/CVU ni alias" : `${noRef.length} cuentas sin CBU/CVU ni alias`}: ${joinNames(noRef)}. ` +
        "Cargalo para que el bot reconozca los comprobantes, o marcá «No usa CBU/CVU ni alias» si es del exterior o no corresponde.",
      href: "/settings/payment-methods",
    });
  }
  if (f.expenseCategories != null) {
    set("settings-expense-categories", { text: plural(f.expenseCategories, "categoría", "categorías"), tone: "muted" });
  }

  // Contratos
  set("settings-contract", versionStatus(f.contractVersions));
  set("settings-room-contract", versionStatus(f.roomContractVersions));
  set("settings-owner-contract", versionStatus(f.ownerContractVersions));

  // Comunicación
  if (f.email) {
    const missing: string[] = [];
    if (!f.email.hasResendKey) {
      pendings.push({ text: "Los correos no salen: falta la clave de Resend (RESEND_API_KEY) en Railway.", href: "/settings/emails" });
      missing.push("Resend");
    }
    if (!f.email.hasFrom) {
      pendings.push({ text: "Falta la casilla remitente de los correos.", href: "/settings/emails" });
      missing.push("remitente");
    }
    if (!f.email.hasAdminEmail) {
      pendings.push({ text: "Falta la casilla de administración (ADMIN_EMAIL) en Railway: no le llegan las actas.", href: "/settings/emails" });
      missing.push("casilla admin");
    }
    set(
      "settings-emails",
      missing.length === 0
        ? { text: "Listos", tone: "ok" }
        : { text: missing.length === 1 ? `Falta ${missing[0]}` : `Faltan ${missing.length} datos`, tone: "warn" },
    );
  }

  if (f.whatsapp) {
    if (!f.whatsapp.connected) {
      set("settings-whatsapp", { text: "Sin conectar", tone: "warn" });
      pendings.push({ text: "WhatsApp no está conectado: la bandeja no recibe ni manda mensajes.", href: "/settings/whatsapp" });
    } else if (!f.whatsapp.hasWebhookSecret) {
      set("settings-whatsapp", { text: "Falta el secreto", tone: "warn" });
      pendings.push({ text: "Falta el secreto del webhook de WhatsApp: no se verifica que los mensajes vengan de Chakra.", href: "/settings/whatsapp" });
    } else {
      set("settings-whatsapp", { text: "Conectada", tone: "ok" });
    }
  }

  if (!f.hasLlm) {
    pendings.push({ text: "Falta la clave de la IA (se carga en Consumo de IA): el bot, las etiquetas y la lectura de comprobantes no andan.", href: "/settings/ai-usage" });
  }
  if (f.bot) {
    const model = llmModelLabel(f.bot.model).replace(/^Claude /, "");
    set(
      "settings-whatsapp-bot",
      !f.hasLlm
        ? { text: "Sin clave de IA", tone: "warn" }
        : f.bot.enabled
          ? { text: `Encendido · ${model}`, tone: "ok" }
          : { text: "Apagado", tone: "muted" },
    );
    if (f.bot.depositPercent == null) {
      pendings.push({
        text: "Falta el % de seña: los comprobantes que mandan los clientes no se comparan contra la seña.",
        href: "/settings/whatsapp/bot?tab=Etiquetas",
      });
    }
  }

  // Equipo y accesos
  if (f.activeUsers != null) set("users", { text: plural(f.activeUsers, "activo", "activos"), tone: "muted" });
  if (f.activeApiTokens) set("settings-api-tokens", { text: plural(f.activeApiTokens, "token activo", "tokens activos"), tone: "muted" });

  // Uso y costos
  if (!f.hasLlm) set("settings-ai-usage", { text: "Sin clave", tone: "warn" });
  else if (f.aiCostThisMonth != null) set("settings-ai-usage", { text: `${formatUsd(f.aiCostThisMonth)} este mes`, tone: "muted" });

  return { status, pendings };
}

/** Estado de la fila «Nube». */
export function buildCloudStatus(f: CloudFacts): SettingsStatus | null {
  if (f.fileBytes != null) {
    const ratio = f.fileBytes / f.fileLimitBytes;
    return {
      text: `${formatBytes(f.fileBytes)} de ${formatBytes(f.fileLimitBytes)}`,
      tone: ratio >= 0.9 ? "warn" : "muted",
    };
  }
  if (f.databaseBytes != null) return { text: `Base: ${formatBytes(f.databaseBytes)}`, tone: "muted" };
  return null;
}
