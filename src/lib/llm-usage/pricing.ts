/**
 * Consumo de la IA (v233): qué partes de Andes usan Claude y cuánto cuesta
 * cada token. Módulo puro (sin "server-only" ni Prisma): lo usan el registro
 * (`record.ts`), la pantalla de Configuración y los tests.
 */

/** Cada uso de la IA en Andes. Agregar uno nuevo acá antes de llamar a `recordLlmUsage`. */
export const LLM_FEATURES = {
  whatsapp_bot: { label: "Bot de WhatsApp", description: "Respuestas automáticas a los clientes." },
  whatsapp_draft: { label: "Borrador con IA", description: "Botón «Borrador con IA» de la bandeja de WhatsApp." },
  whatsapp_playground: { label: "Probar el bot", description: "Configuración → Bot → Probar." },
  whatsapp_classify: { label: "Etiquetas de WhatsApp", description: "Tema, fuente y datos del pedido de cada chat." },
  whatsapp_attachment: { label: "Lectura de comprobantes", description: "Fotos y PDF que mandan los clientes por WhatsApp." },
  bot_documents: { label: "Documentos del bot", description: "Resumen de los documentos largos de la base de conocimiento." },
  competitor_prices: { label: "Analizador de precios", description: "Precios de la competencia: lectura de precios y categorías." },
  reports_summary: { label: "Resumen del informe mensual", description: "El texto del correo del informe mensual." },
} as const;

export type LlmFeature = keyof typeof LLM_FEATURES;

export function llmFeatureLabel(feature: string): string {
  return (LLM_FEATURES as Record<string, { label: string }>)[feature]?.label ?? feature;
}

export type LlmTokenCounts = {
  calls: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  /**
   * Parte de `cacheWriteTokens` escrita con el caché de 1 hora (v260), que
   * cuesta el doble de la entrada en vez de 1,25×. Solo se usa para el costo:
   * no se guarda aparte.
   */
  cacheWrite1hTokens?: number;
};

/** USD por millón de tokens. Precios de lista de Anthropic (API directa). `cacheWrite` es la escritura de 5 minutos; la de 1 hora es el doble de `input`. */
type ModelPrice = { label: string; input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * Precios de lista vigentes a diciembre 2026. Si Anthropic cambia un precio,
 * se actualiza acá: lo ya registrado queda con el costo de su momento.
 * Haiku 5.5 tiene una tarifa más cara para pedidos de más de 100.000 tokens
 * de entrada; los de Andes no llegan, así que se usa la normal.
 */
const MODEL_PRICES: Record<string, ModelPrice> = {
  "claude-haiku-4-5": { label: "Claude Haiku 4.5", input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  "claude-haiku-5-5": { label: "Claude Haiku 5.5", input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5": { label: "Claude Sonnet 5", input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5", input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { label: "Claude Opus 5.5", input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

/** "claude-haiku-4-5-20251001" → "claude-haiku-4-5": la API puede devolver el id con fecha. */
function priceKey(model: string): string {
  return model.replace(/-\d{8}$/, "");
}

function priceFor(model: string): ModelPrice | null {
  return MODEL_PRICES[priceKey(model)] ?? null;
}

export function llmModelLabel(model: string): string {
  return priceFor(model)?.label ?? model;
}

/** Costo estimado en USD; null si el modelo no está en la tabla. */
export function estimateCostUsd(model: string, t: LlmTokenCounts): number | null {
  const p = priceFor(model);
  if (!p) return null;
  const write1h = Math.min(t.cacheWrite1hTokens ?? 0, t.cacheWriteTokens);
  const write5m = t.cacheWriteTokens - write1h;
  return (
    (t.inputTokens * p.input +
      t.outputTokens * p.output +
      t.cacheReadTokens * p.cacheRead +
      write5m * p.cacheWrite +
      write1h * p.input * 2) /
    1_000_000
  );
}

/** El `usage` de una respuesta de la API → nuestros contadores (una llamada). */
export function countsFromApiUsage(
  usage: {
    input_tokens?: number | null;
    output_tokens?: number | null;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
    cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null;
  } | null | undefined,
): LlmTokenCounts {
  return {
    calls: 1,
    inputTokens: usage?.input_tokens ?? 0,
    cacheReadTokens: usage?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage?.cache_creation_input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cacheWrite1hTokens: usage?.cache_creation?.ephemeral_1h_input_tokens ?? 0,
  };
}

/** Total de tokens de entrada (sin caché + leídos + escritos en caché). */
export function totalInputTokens(t: Pick<LlmTokenCounts, "inputTokens" | "cacheReadTokens" | "cacheWriteTokens">): number {
  return t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
}

const USD = new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const USD_SMALL = new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 });

/** USD con 2 decimales; con 4 si es menos de un dólar y no es cero (montos chicos de Haiku). */
export function formatUsd(value: number): string {
  return value > 0 && value < 1 ? USD_SMALL.format(value) : USD.format(value);
}

/** Tokens compactos: 1.234 → "1.234", 1.234.567 → "1,23 M". */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("es-AR", { maximumFractionDigits: 2 })} M`;
  return n.toLocaleString("es-AR");
}
