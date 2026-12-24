import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { client } from "@/lib/competitor-prices/llm";
import { resolveBotModel, type BotModelOption } from "@/lib/whatsapp/bot/models";
import { toWhatsAppFormat } from "@/lib/whatsapp/bot/whatsapp-format";
import { findMatch } from "@/lib/whatsapp/bot/security";
import { buildExamplesBlock, buildStaticSystemText, type GeneralConditions, type BotPolicy } from "@/lib/whatsapp/bot/prompt";
import { exampleQuery, selectRelevantExamples, type BotExample } from "@/lib/whatsapp/bot/example-selection";
import type { AvailabilityToolInput, AvailabilityToolResult } from "@/lib/whatsapp/bot/availability";
import type { ReservationSummary } from "@/lib/whatsapp/bot/my-reservations";
import type { BookingLinkRequest, BookingLinkResult } from "@/lib/booking-links/create";

export type TranscriptTurn = { role: "user" | "assistant"; content: string };

export type BotOutcome = "none" | "client_accepted" | "awaiting_client";

export type BotReplyResult = {
  reply: string;
  escalate: boolean;
  escalateReason: string | null;
  escalateTrigger: "confidence" | "blocked_word" | null;
  /** Clasificación interna del resultado comercial de la charla — ver OUTCOME_INSTRUCTIONS en prompt.ts. Sirve para priorizar el inbox (conversationState en conversations.ts), no se manda al cliente. */
  outcome: BotOutcome;
  /** Tokens de todos los llamados de esta respuesta (el Playground los muestra, v171). */
  usage: BotUsage;
  /** Preguntas de los ejemplos que fueron en el prompt. */
  examplesUsed: string[];
  /** Se generó un link de pre-reserva en esta respuesta (regla "A confirmar", v175). */
  bookingLinkCreated: boolean;
};

/** Lo que hicieron las herramientas en una respuesta. */
type ToolTrace = { bookingLinkCreated: boolean };

export type BotUsage = {
  calls: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  /** Parte de `cacheWriteTokens` con el caché de 1 hora (cuesta distinto, ver pricing.ts). */
  cacheWrite1hTokens: number;
};

function emptyUsage(): BotUsage {
  return { calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, cacheWrite1hTokens: 0 };
}

function addUsage(acc: BotUsage, msg: Anthropic.Message) {
  acc.calls += 1;
  const u = msg.usage;
  if (!u) return;
  acc.inputTokens += u.input_tokens ?? 0;
  acc.cacheReadTokens += u.cache_read_input_tokens ?? 0;
  acc.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
  acc.outputTokens += u.output_tokens ?? 0;
  acc.cacheWrite1hTokens += u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
}

/** Ejecutores reales de las tools de datos — inyectados por el llamador (respond.ts /
 *  el Playground) para que este módulo no toque Prisma directo y siga siendo testeable. */
export type BotTools = {
  checkAvailability: (input: AvailabilityToolInput) => Promise<AvailabilityToolResult>;
  getMyReservations: (input: { bookingNumber?: string }) => Promise<ReservationSummary[]>;
  /** Link de reserva (v172). Sin esto la herramienta no se ofrece (borrador con IA). */
  createBookingLink?: (input: BookingLinkRequest) => Promise<BookingLinkResult>;
};

const RESPOND_TOOL = {
  name: "respond",
  description: "Genera la respuesta final del bot para el cliente de WhatsApp.",
  input_schema: {
    type: "object" as const,
    properties: {
      reply: { type: "string", description: "El mensaje a mandar al cliente. Breve, en español, tono amable." },
      escalate: { type: "boolean", description: "true si hay que derivar a un humano en vez de mandar `reply`." },
      escalateReason: { type: "string", description: "Motivo breve, solo si escalate=true." },
      outcome: {
        type: "string",
        enum: ["none", "client_accepted", "awaiting_client"],
        description:
          'Clasificación interna del resultado de esta respuesta, para priorizar el inbox del equipo — NO se le manda al cliente. "client_accepted" si el cliente acaba de aceptar una propuesta concreta y falta que una persona arme la reserva. "awaiting_client" si le diste una cotización (completa o de referencia) y quedó en responder después. "none" para cualquier otro caso.',
      },
    },
    required: ["reply", "escalate"],
  },
};

const CHECK_AVAILABILITY_TOOL = {
  name: "check_availability",
  description:
    "Consulta qué autos están libres para un rango de fechas (y, opcionalmente, una marca/modelo puntual). Usala siempre que el cliente pregunte por disponibilidad — nunca inventes si hay autos libres.",
  input_schema: {
    type: "object" as const,
    properties: {
      startDate: { type: "string", description: "Fecha de retiro, formato YYYY-MM-DD." },
      endDate: { type: "string", description: "Fecha de devolución, formato YYYY-MM-DD." },
      pickupTime: {
        type: "string",
        description:
          'Opcional: hora de retiro que ya dijo el cliente, HH:MM (24 h). Mandala junto con returnTime: el precio ya sale con las horas extra, y la respuesta trae "pickup_slot" (si el turno de entrega de esa hora ya está lleno y el próximo libre).',
      },
      returnTime: { type: "string", description: "Opcional: hora de devolución que ya dijo el cliente, HH:MM (24 h). Va junto con pickupTime." },
      vehicleQuery: {
        type: "string",
        description: 'Opcional: marca/modelo puntual que pidió el cliente (ej. "Cronos", "camioneta"). Dejalo vacío para ver todos los disponibles.',
      },
    },
    required: ["startDate", "endDate"],
  },
};

const GET_MY_RESERVATIONS_TOOL = {
  name: "get_my_reservations",
  description:
    "Busca las reservas del cliente que te está escribiendo AHORA (nunca de otra persona) — estado, auto, fechas, total y saldo. Usala siempre que pregunte por su reserva, un saldo, o te dé un número de reserva.",
  input_schema: {
    type: "object" as const,
    properties: {
      bookingNumber: { type: "string", description: "Opcional: número de reserva que dio el cliente, tal cual lo escribió." },
    },
    required: [],
  },
};

const CREATE_BOOKING_LINK_TOOL = {
  name: "create_booking_link",
  description:
    "Genera el link de reserva para que el cliente complete sus datos y pague en la web, con el auto, las fechas, los horarios y los lugares ya cargados, y bloquea el auto mientras el link está vigente. Usala solo cuando el cliente aceptó un auto y fechas concretas y quiere reservar. Un turno de entrega lleno nunca la frena: si el cliente insiste en esa hora, generala igual.",
  input_schema: {
    type: "object" as const,
    properties: {
      vehicle: { type: "string", description: 'El auto tal como lo devolvió check_availability (ej. "Renault Logan Life 1.6").' },
      pickupDate: { type: "string", description: "Fecha de retiro, YYYY-MM-DD." },
      pickupTime: { type: "string", description: "Hora de retiro que dijo el cliente, HH:MM (24 h)." },
      returnDate: { type: "string", description: "Fecha de devolución, YYYY-MM-DD." },
      returnTime: { type: "string", description: "Hora de devolución que dijo el cliente, HH:MM (24 h)." },
      pickupPlace: { type: "string", description: 'Lugar de retiro como lo dijo el cliente ("oficina", "aeropuerto", "hotel"). Vacío = la oficina.' },
      returnPlace: { type: "string", description: "Lugar de devolución. Vacío = el mismo del retiro." },
      language: { type: "string", enum: ["es", "en"], description: "Idioma en que escribe el cliente." },
    },
    required: ["vehicle", "pickupDate", "pickupTime", "returnDate", "returnTime"],
  },
};

/** Tools de datos disponibles en la fase de consulta — `respond` NUNCA entra
 *  acá: con `tool_choice: "auto"` el modelo puede simplemente no llamar
 *  ninguna, así que si `respond` compitiera en esta lista, "auto" podía
 *  resolver con texto plano sin pasar por ninguna tool y el bot escalaba
 *  siempre (bug real de producción — ver la fase forzada de abajo). */
const DATA_TOOLS = [CHECK_AVAILABILITY_TOOL, GET_MY_RESERVATIONS_TOOL];

/** Las tools de datos de una respuesta: el link de reserva solo si quien llama lo ofrece. */
function dataToolsFor(tools: BotTools): Anthropic.Tool[] {
  return tools.createBookingLink ? [...DATA_TOOLS, CREATE_BOOKING_LINK_TOOL] : DATA_TOOLS;
}
/** Cota la cantidad de idas y vueltas de consulta de datos por mensaje (costo/latencia). */
const MAX_TOOL_ROUNDS = 4;

/** Misma forma que `RESPOND_TOOL`, como salida estructurada (`finalMode: "json"`, modelos 5.x). Todos los campos obligatorios: `escalateReason` vacío = sin motivo. */
const RESPOND_SCHEMA = {
  type: "object",
  properties: {
    reply: RESPOND_TOOL.input_schema.properties.reply,
    escalate: RESPOND_TOOL.input_schema.properties.escalate,
    escalateReason: { type: "string", description: "Motivo breve si escalate=true; vacío si no." },
    outcome: RESPOND_TOOL.input_schema.properties.outcome,
  },
  required: ["reply", "escalate", "escalateReason", "outcome"],
  additionalProperties: false,
};

type RespondInput = { reply: string; escalate: boolean; escalateReason?: string; outcome?: BotOutcome };

/** El modelo se negó a responder (`stop_reason: "refusal"`, clasificadores de seguridad de los modelos 5.x): se deriva a una persona. */
class ModelRefusalError extends Error {}

/**
 * Caché (v260). El prompt fijo (personalidad, políticas, precios,
 * conocimiento) es igual para todos los chats: va con el caché de 1 hora para
 * que sobreviva a los ratos sin mensajes (con el de 5 minutos, cada mensaje
 * después de una pausa volvía a pagarlo entero, y al 125%). Lo que sigue
 * (contexto, ejemplos, chat y consultas) cambia con cada mensaje: lo cachea el
 * caché automático de 5 minutos, que alcanza para las llamadas siguientes de
 * la misma respuesta. El de 1 hora tiene que ir antes que el de 5 minutos.
 */
const STATIC_CACHE: Anthropic.CacheControlEphemeral = { type: "ephemeral", ttl: "1h" };
const TAIL_CACHE: Anthropic.CacheControlEphemeral = { type: "ephemeral" };

/** Parámetros comunes a todas las llamadas según el modelo elegido: Haiku 4.5 no acepta `effort`; los 5.x piensan y necesitan más `max_tokens`. */
function baseParams(model: BotModelOption) {
  return {
    model: model.id,
    max_tokens: model.maxTokens,
    cache_control: TAIL_CACHE,
    ...(model.effort ? { output_config: { effort: model.effort } } : {}),
  };
}

/** Respuesta final como salida estructurada (`finalMode: "json"`). */
function jsonOutputConfig(model: BotModelOption): Anthropic.OutputConfig {
  return {
    ...(model.effort ? { effort: model.effort } : {}),
    format: { type: "json_schema", schema: RESPOND_SCHEMA },
  };
}

/** El JSON de la respuesta final, o null si el modelo no lo devolvió completo. */
function parseJsonReply(msg: Anthropic.Message): RespondInput | null {
  if (msg.stop_reason === "max_tokens") return null;
  // Leer por tipo de bloque: los modelos 5.x pueden devolver bloques `thinking` antes del texto.
  const text = msg.content
    .filter((c): c is Anthropic.TextBlock => c.type === "text")
    .map((c) => c.text)
    .join("");
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as RespondInput;
    if (typeof parsed.reply !== "string" || typeof parsed.escalate !== "boolean") return null;
    return { ...parsed, escalateReason: parsed.escalateReason?.trim() || undefined };
  } catch {
    return null;
  }
}

function assertNotRefused(msg: Anthropic.Message, usage: BotUsage) {
  addUsage(usage, msg);
  if (msg.stop_reason === "refusal") throw new ModelRefusalError("El modelo se negó a responder este mensaje.");
}

/**
 * Llamado final que garantiza una respuesta estructurada, tenga o no datos
 * consultados antes. Dos formas según el modelo (ver `finalMode` en
 * models.ts): forzando la tool `respond` (Haiku 4.5, como siempre) o con
 * salida estructurada. En la segunda van las mismas `DATA_TOOLS` de la fase de
 * consulta con `tool_choice: "none"`: la API exige declarar las tools si el
 * historial trae tool_use, y repetir la lista tal cual mantiene el caché.
 */
async function callModelForFinal(
  model: BotModelOption,
  system: Anthropic.TextBlockParam[],
  messages: Anthropic.MessageParam[],
  usage: BotUsage,
  dataTools: Anthropic.Tool[],
): Promise<RespondInput> {
  if (model.finalMode === "forced_tool") {
    const msg = await (await client()).messages.create({
      ...baseParams(model),
      system,
      tools: [RESPOND_TOOL],
      tool_choice: { type: "tool", name: "respond" },
      messages,
    });
    assertNotRefused(msg, usage);
    const toolUse = msg.content.find((c) => c.type === "tool_use");
    if (!toolUse || toolUse.type !== "tool_use") throw new Error("El modelo no devolvió una respuesta.");
    return toolUse.input as RespondInput;
  }

  const msg = await (await client()).messages.create({
    ...baseParams(model),
    output_config: jsonOutputConfig(model),
    system,
    tools: dataTools,
    tool_choice: { type: "none" },
    messages,
  });
  assertNotRefused(msg, usage);
  if (msg.stop_reason === "max_tokens") throw new Error("La respuesta del modelo quedó cortada.");
  const parsed = parseJsonReply(msg);
  if (!parsed) throw new Error("El modelo no devolvió una respuesta.");
  return parsed;
}

async function executeDataTool(use: Anthropic.ToolUseBlock, tools: BotTools, trace: ToolTrace): Promise<unknown> {
  try {
    if (use.name === "check_availability") {
      return await tools.checkAvailability(use.input as AvailabilityToolInput);
    }
    if (use.name === "get_my_reservations") {
      return await tools.getMyReservations(use.input as { bookingNumber?: string });
    }
    if (use.name === "create_booking_link" && tools.createBookingLink) {
      const result = await tools.createBookingLink(use.input as BookingLinkRequest);
      if (result.ok) trace.bookingLinkCreated = true;
      return result;
    }
    return { error: `Herramienta desconocida: ${use.name}` };
  } catch (err) {
    console.error(`whatsapp bot: tool ${use.name} failed`, err);
    return { error: "No se pudo consultar esta información ahora mismo." };
  }
}

/**
 * Fase de consulta: el modelo puede llamar `check_availability`/
 * `get_my_reservations` con `tool_choice: "auto"` (solo esas dos tools —
 * ver nota en `DATA_TOOLS`). En cuanto una respuesta no pide más datos
 * (`toolUses.length === 0`), corta.
 *
 * Con `finalMode: "json"` (v260) cada llamada ya pide la salida estructurada:
 * la que no pide datos ES la respuesta final (`final`), y se ahorra la
 * llamada aparte de `callModelForFinal` que antes repetía todo el prompt.
 * Esa llamada queda solo si se agotan las rondas o el JSON no vino completo.
 * Con Haiku 4.5 (`forced_tool`) la respuesta final sigue siendo aparte.
 */
async function gatherToolData(
  model: BotModelOption,
  system: Anthropic.TextBlockParam[],
  transcript: TranscriptTurn[],
  tools: BotTools,
  usage: BotUsage,
  trace: ToolTrace,
): Promise<{ messages: Anthropic.MessageParam[]; final: RespondInput | null }> {
  const messages: Anthropic.MessageParam[] = transcript.map((t) => ({ role: t.role, content: t.content }));
  let withJson = model.finalMode === "json";

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const params = {
      ...baseParams(model),
      system,
      tools: dataToolsFor(tools),
      tool_choice: { type: "auto" } as const,
      messages,
    };
    let msg: Anthropic.Message;
    try {
      msg = await (await client()).messages.create(withJson ? { ...params, output_config: jsonOutputConfig(model) } : params);
    } catch (err) {
      // Red de seguridad: si la API no aceptara la salida estructurada junto
      // con las tools en modo "auto", se sigue como antes (respuesta aparte).
      if (!withJson || !(err instanceof Anthropic.BadRequestError)) throw err;
      console.error("[bot] salida estructurada en la consulta rechazada, sigue con la respuesta aparte:", err.message);
      withJson = false;
      msg = await (await client()).messages.create(params);
    }
    assertNotRefused(msg, usage);
    const toolUses = msg.content.filter((c): c is Anthropic.ToolUseBlock => c.type === "tool_use");
    if (toolUses.length === 0) {
      // el modelo ya tiene lo que necesita para responder
      return { messages, final: withJson ? parseJsonReply(msg) : null };
    }

    // El turno completo, con los bloques `thinking` tal cual (los modelos 5.x los necesitan intactos).
    messages.push({ role: "assistant", content: msg.content as unknown as Anthropic.ContentBlockParam[] });
    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const use of toolUses) {
      toolResults.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(await executeDataTool(use, tools, trace)) });
    }
    messages.push({ role: "user", content: toolResults });
  }

  return { messages, final: null };
}

/**
 * Genera la respuesta del bot. El chequeo de `escalationWords` contra el
 * último mensaje del cliente pasa ANTES de llegar acá (ver respond.ts) para
 * no gastar el llamado; acá solo se revisan `blockedWords` contra la
 * respuesta YA generada, con 1 reintento pidiendo reformular.
 */
export async function generateBotReply(input: {
  config: {
    prompt: string;
    blockedWords: string[];
    escalationWords: string[];
    examples: BotExample[];
    /** Id del modelo elegido en Configuración (ver models.ts); vacío o desconocido = Haiku 4.5. */
    model?: string | null;
  };
  knowledgeBlock: string | null;
  conditions?: GeneralConditions | null;
  /** Lista de precios de referencia por modelo (`getBotPriceList`). */
  priceList?: string | null;
  policies?: BotPolicy[];
  contextLine: string;
  transcript: TranscriptTurn[];
  tools: BotTools;
  /**
   * "relevant" (default, v171): solo los ejemplos más parecidos al mensaje
   * del cliente, fuera del bloque cacheado. "all": todos dentro del bloque
   * cacheado, como antes de v171 (solo el Playground, para comparar).
   */
  examplesMode?: "relevant" | "all";
  /** Minutos del link de reserva, para la instrucción del prompt (v172). Solo cuenta si `tools.createBookingLink` existe. */
  bookingLinkMinutes?: number | null;
  /**
   * Guarda el consumo de la respuesta (v233), también si el modelo se negó o
   * falló a mitad de camino. Inyectado por el llamador para que este módulo
   * siga sin tocar Prisma.
   */
  recordUsage?: (model: string, usage: BotUsage) => Promise<void>;
}): Promise<BotReplyResult> {
  const model = resolveBotModel(input.config.model);
  const usage = emptyUsage();
  const examples =
    input.examplesMode === "all"
      ? input.config.examples
      : selectRelevantExamples(input.config.examples, exampleQuery(input.transcript));
  const examplesUsed = examples.map((e) => e.question);
  const trace: ToolTrace = { bookingLinkCreated: false };
  try {
    const result = await generateWithModel(model, input, examples, usage, trace);
    // Lo que sale del bot (WhatsApp, borrador, Playground) ya va con el formato de WhatsApp.
    return { ...result, reply: toWhatsAppFormat(result.reply), usage, examplesUsed, bookingLinkCreated: trace.bookingLinkCreated };
  } catch (err) {
    if (!(err instanceof ModelRefusalError)) throw err;
    return {
      reply: "",
      escalate: true,
      escalateReason: "El modelo de IA se negó a responder este mensaje.",
      escalateTrigger: "confidence",
      outcome: "none",
      usage,
      examplesUsed,
      bookingLinkCreated: trace.bookingLinkCreated,
    };
  } finally {
    if (usage.calls > 0) await input.recordUsage?.(model.id, usage);
  }
}

type ModelResult = Omit<BotReplyResult, "usage" | "examplesUsed" | "bookingLinkCreated">;

async function generateWithModel(
  model: BotModelOption,
  input: Parameters<typeof generateBotReply>[0],
  examples: BotExample[],
  usage: BotUsage,
  trace: ToolTrace,
): Promise<ModelResult> {
  const allInCache = input.examplesMode === "all";
  const staticText = buildStaticSystemText({
    prompt: input.config.prompt,
    blockedWords: input.config.blockedWords,
    escalationWords: input.config.escalationWords,
    // Los ejemplos elegidos cambian con cada mensaje: van fuera del bloque
    // cacheado para no invalidar el caché del resto del prompt.
    examples: allInCache ? examples : [],
    knowledgeBlock: input.knowledgeBlock,
    conditions: input.conditions,
    priceList: input.priceList,
    policies: input.policies,
    finalMode: model.finalMode,
    bookingLinkMinutes: input.tools.createBookingLink ? (input.bookingLinkMinutes ?? 30) : null,
  });
  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: staticText, cache_control: STATIC_CACHE },
    {
      type: "text",
      text: [input.contextLine, allInCache ? null : buildExamplesBlock(examples)].filter(Boolean).join("\n\n"),
    },
  ];

  const gathered = await gatherToolData(model, system, input.transcript, input.tools, usage, trace);
  const dataTools = dataToolsFor(input.tools);
  const first = gathered.final ?? (await callModelForFinal(model, system, gathered.messages, usage, dataTools));
  if (first.escalate) {
    return {
      reply: first.reply,
      escalate: true,
      escalateReason: first.escalateReason ?? null,
      escalateTrigger: "confidence",
      outcome: "none",
    };
  }

  const blocked = findMatch(first.reply, input.config.blockedWords);
  if (!blocked) {
    return {
      reply: first.reply,
      escalate: false,
      escalateReason: null,
      escalateTrigger: null,
      outcome: first.outcome ?? "none",
    };
  }

  // Un reintento pidiendo reformular sin la palabra bloqueada — los datos ya
  // se consultaron arriba, así que alcanza con forzar `respond` de nuevo
  // sobre una reconstrucción simple en texto plano (sin los tool_use/
  // tool_result de la fase de consulta).
  const retryMessages: TranscriptTurn[] = [
    ...input.transcript,
    { role: "assistant", content: first.reply },
    { role: "user", content: `Esa respuesta menciona algo que no podés decir ("${blocked}"). Reformulala sin eso.` },
  ];
  try {
    const second = await callModelForFinal(model, system, retryMessages, usage, dataTools);
    if (!second.escalate && !findMatch(second.reply, input.config.blockedWords)) {
      return {
        reply: second.reply,
        escalate: false,
        escalateReason: null,
        escalateTrigger: null,
        outcome: second.outcome ?? "none",
      };
    }
  } catch (err) {
    if (err instanceof ModelRefusalError) throw err;
    // el reintento falló — cae al handoff de abajo
  }
  return {
    reply: first.reply,
    escalate: true,
    escalateReason: `La respuesta generada mencionaba una palabra bloqueada ("${blocked}") y el reintento no la resolvió.`,
    escalateTrigger: "blocked_word",
    outcome: "none",
  };
}
