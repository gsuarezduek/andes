import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/encryption";

/**
 * Clave de la API de Anthropic (v260). Manda la cargada en Configuración →
 * Consumo de IA (`LlmSettings`, cifrada); si no hay, `ANTHROPIC_API_KEY` de
 * Railway. Todo lugar que llame a Claude saca el cliente y el "¿hay clave?"
 * de acá, nunca de `process.env` directo.
 */

export type LlmKeySource = "settings" | "env";

type Resolved = { key: string; source: LlmKeySource } | null;

// Se lee en cada mensaje del bot: un minuto de caché ahorra la consulta y el
// descifrado. Guardar o quitar la clave lo borra (`clearLlmKeyCache`).
const CACHE_MS = 60_000;
let cache: { value: Resolved; at: number } | null = null;

export function clearLlmKeyCache(): void {
  cache = null;
}

function envKey(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

async function resolveKey(): Promise<Resolved> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let value: Resolved = null;
  try {
    const row = await prisma.llmSettings.findUnique({ where: { id: 1 }, select: { apiKeyEnc: true } });
    if (row?.apiKeyEnc) value = { key: decrypt(row.apiKeyEnc), source: "settings" };
  } catch (err) {
    // Base caída o ENCRYPTION_KEY cambiada: no cortar la IA si Railway tiene una.
    console.error("[llm-key] no se pudo leer la clave guardada:", err);
  }
  if (!value) {
    const fromEnv = envKey();
    if (fromEnv) value = { key: fromEnv, source: "env" };
  }
  cache = { value, at: Date.now() };
  return value;
}

export async function hasLlmKey(): Promise<boolean> {
  return (await resolveKey()) !== null;
}

/** Cliente de Anthropic con la clave vigente. Tira si no hay ninguna cargada. */
export async function anthropicClient(): Promise<Anthropic> {
  const resolved = await resolveKey();
  if (!resolved) throw new Error("Falta configurar la clave de la IA.");
  return new Anthropic({ apiKey: resolved.key });
}

export type LlmKeyStatus = {
  source: LlmKeySource | null;
  /** Últimos 4 caracteres de la clave en uso. */
  last4: string | null;
  /** Hay una de respaldo en Railway (para avisar qué pasa al quitar la de Configuración). */
  hasEnvKey: boolean;
  updatedAt: Date | null;
  updatedByName: string | null;
};

/** Para la tarjeta de Consumo de IA. No devuelve la clave, solo el final. */
export async function getLlmKeyStatus(): Promise<LlmKeyStatus> {
  const row = await prisma.llmSettings.findUnique({
    where: { id: 1 },
    select: { apiKeyEnc: true, apiKeyLast4: true, updatedAt: true, updatedByName: true },
  });
  const fromEnv = envKey();
  if (row?.apiKeyEnc) {
    return {
      source: "settings",
      last4: row.apiKeyLast4,
      hasEnvKey: Boolean(fromEnv),
      updatedAt: row.updatedAt,
      updatedByName: row.updatedByName,
    };
  }
  return {
    source: fromEnv ? "env" : null,
    last4: fromEnv ? fromEnv.slice(-4) : null,
    hasEnvKey: Boolean(fromEnv),
    updatedAt: null,
    updatedByName: null,
  };
}

/**
 * Prueba una clave contra Anthropic antes de guardarla: lista un modelo, que
 * no consume tokens (por eso no pasa por `recordMessageUsage`). Devuelve el
 * error para mostrar, o null si anda.
 */
export async function verifyAnthropicKey(key: string): Promise<string | null> {
  try {
    await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
    return null;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return "Anthropic rechazó la clave: revisá que esté completa y activa.";
    if (err instanceof Anthropic.PermissionDeniedError) return "La clave no tiene permiso para usar la API.";
    if (err instanceof Anthropic.APIConnectionError) return "No se pudo conectar con Anthropic. Probá de nuevo en un rato.";
    console.error("[llm-key] error al probar la clave:", err);
    return "No se pudo probar la clave con Anthropic. Probá de nuevo en un rato.";
  }
}
