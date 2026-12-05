/**
 * Modelos de Claude que se pueden elegir para el bot de WhatsApp
 * (Configuración → Bot → Personalidad). Módulo puro, sin "server-only": lo
 * usan tanto la llamada a la API (reply.ts) como el selector del formulario.
 *
 * Cada modelo trae cómo hay que llamarlo, porque no todos aceptan lo mismo:
 * - `finalMode: "forced_tool"` → la respuesta final se fuerza con
 *   `tool_choice: { type: "tool", name: "respond" }` (lo que el bot hizo
 *   siempre). Solo Haiku 4.5: es el comportamiento ya probado en producción.
 * - `finalMode: "json"` → la respuesta final sale como salida estructurada
 *   (`output_config.format`). Sonnet 5.5 y Opus 5.5 rechazan con 400 el
 *   `tool_choice` forzado; Haiku 5.5 lo acepta pero sin pensar antes, así que
 *   también va por acá.
 * - `effort`: cuánto piensa el modelo (los 5.x piensan solos; Haiku 4.5 no
 *   acepta el parámetro). `maxTokens` deja lugar para ese pensamiento.
 */

export type BotFinalMode = "forced_tool" | "json";
export type BotEffort = "low" | "medium" | "high";

export type BotModelOption = {
  id: string;
  label: string;
  /** Una línea para el selector: para qué sirve y cuánto cuesta. */
  description: string;
  finalMode: BotFinalMode;
  effort: BotEffort | null;
  maxTokens: number;
};

export const DEFAULT_BOT_MODEL = "claude-haiku-4-5-20251001";

export const BOT_MODELS: BotModelOption[] = [
  {
    id: DEFAULT_BOT_MODEL,
    label: "Claude Haiku 4.5 (actual)",
    description: "El modelo con el que viene funcionando el bot. Rápido, no razona antes de responder.",
    finalMode: "forced_tool",
    effort: null,
    maxTokens: 1024,
  },
  {
    id: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    description:
      "La versión nueva de Haiku: sigue mejor las instrucciones y razona antes de responder. Es el más barato (cerca de 10 veces menos que Haiku 4.5).",
    finalMode: "json",
    // `high`: la guía de Anthropic lo recomienda para asistentes de atención
    // donde importa respetar las reglas del prompt.
    effort: "high",
    maxTokens: 8000,
  },
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5 (recomendado)",
    description:
      "Mucho más capaz para seguir políticas, cotizar y saber cuándo derivar. Cuesta unas 2 veces lo que Haiku 4.5.",
    finalMode: "json",
    // `medium`: punto de partida recomendado para charlas con varias
    // consultas de herramientas (disponibilidad, reservas).
    effort: "medium",
    maxTokens: 8000,
  },
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    description:
      "El más capaz. Cuesta unas 4 veces lo que Haiku 4.5 y tarda más en contestar.",
    finalMode: "json",
    effort: "medium",
    maxTokens: 8000,
  },
];

export function isBotModelId(id: string): boolean {
  return BOT_MODELS.some((m) => m.id === id);
}

/** Modelo guardado → opción completa. Un id desconocido (ej. un modelo que se sacó de la lista) cae al default. */
export function resolveBotModel(id: string | null | undefined): BotModelOption {
  return BOT_MODELS.find((m) => m.id === id) ?? BOT_MODELS[0];
}
