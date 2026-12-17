"use server";

import { getBotGeneralConditions } from "@/lib/whatsapp/bot/general-conditions";
import { getTemplateContext } from "@/lib/whatsapp/template-values";
import { fillBotTexts, logBotVariableMisses } from "@/lib/whatsapp/bot/variables";
import { getBotPriceList } from "@/lib/whatsapp/bot/price-list";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { prisma } from "@/lib/prisma";
import { cleanInboxPatch, inboxSettings, type InboxSettings } from "@/lib/whatsapp/inbox-settings";
import { uploadDocument } from "@/lib/whatsapp/bot/documents";
import { buildKnowledgeBlock } from "@/lib/whatsapp/bot/knowledge";
import { generateBotReply, type BotTools, type BotUsage, type TranscriptTurn } from "@/lib/whatsapp/bot/reply";
import { recordLlmUsage } from "@/lib/llm-usage/record";
import { checkAvailability } from "@/lib/whatsapp/bot/availability";
import { createBookingLink } from "@/lib/booking-links/create";
import { todayContextLine } from "@/lib/whatsapp/bot/rental-context";
import { isBotModelId } from "@/lib/whatsapp/bot/models";
import { isValidScheduleHour } from "@/lib/whatsapp/bot/schedule";
import { isValidBookingLinkMinutes } from "@/lib/booking-links/web";
import { MAX_BOT_EXAMPLES, type BotExample } from "@/lib/whatsapp/bot/example-selection";
import { ownAccounts, readAttachment } from "@/lib/whatsapp/attachments/analyze";
import { isReceipt, receiptNoteText } from "@/lib/whatsapp/attachments/analysis";
import { compareReceipt } from "@/lib/whatsapp/attachments/receipt";
import { clientTurnText, directReceiptReply, type TurnMedia } from "@/lib/whatsapp/attachments/turn";
import { mentionsPrice } from "@/lib/whatsapp/labels";

// Todas las acciones de esta pestaña usan `requireUser` (no `requireAdmin`) a
// propósito: es "entrenamiento en equipo" — cualquier empleado carga
// políticas/ejemplos, no solo un admin.

export type ActionState = { ok?: boolean; error?: string };

async function getOrCreateConfig() {
  return prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** Estos forms/paneles se reusan en dos páginas (Configuración y el inbox de WhatsApp) — revalidar ambas. */
function revalidateBotPages() {
  revalidatePath("/settings/whatsapp/bot");
  revalidatePath("/whatsapp");
}

/** Prender/apagar el bot sin tocar el resto de la config — el switch rápido de `/whatsapp`. */
export async function toggleGlobalBot(enabled: boolean) {
  await requireUser();
  await prisma.whatsAppBotConfig.upsert({
    where: { id: 1 },
    create: { id: 1, enabled },
    update: { enabled },
  });
  revalidateBotPages();
}

type PersonalityPatch = Partial<{
  enabled: boolean;
  onlyNewConversations: boolean;
  trainingPhones: string[];
  prompt: string;
  model: string;
  scheduleEnabled: boolean;
  scheduleFromHour: number;
  scheduleToHour: number;
  bookingLinkMinutes: number;
}>;

/** Autoguardado: se llama en cada cambio (checkbox, chip agregada/sacada, o texto con debounce) — sin botón "Guardar". */
export async function updatePersonality(patch: PersonalityPatch) {
  await requireUser();
  if (patch.model !== undefined && !isBotModelId(patch.model)) return;
  if (patch.scheduleFromHour !== undefined && !isValidScheduleHour(patch.scheduleFromHour)) return;
  if (patch.scheduleToHour !== undefined && !isValidScheduleHour(patch.scheduleToHour)) return;
  if (patch.bookingLinkMinutes !== undefined && !isValidBookingLinkMinutes(patch.bookingLinkMinutes)) return;
  await getOrCreateConfig();
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data: patch });
  revalidateBotPages();
}

type SecurityPatch = Partial<{
  blockedWords: string[];
  escalationWords: string[];
  handoffMessage: string | null;
}>;

export async function updateSecurity(patch: SecurityPatch) {
  await requireUser();
  await getOrCreateConfig();
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data: patch });
  revalidateBotPages();
}

const EXAMPLES_FULL = `Ya hay ${MAX_BOT_EXAMPLES} ejemplos, el máximo. Sacá o editá uno para agregar otro.`;

/** Guarda la lista entera de Ejemplos. Pasado el tope no guarda nada y avisa: antes cortaba a 20 en silencio (v171). */
export async function updateExamples(examples: BotExample[]): Promise<ActionState> {
  await requireUser();
  if (examples.length > MAX_BOT_EXAMPLES) return { error: EXAMPLES_FULL };
  const trimmed = examples.map((e) => ({ question: e.question.slice(0, 500), answer: e.answer.slice(0, 500) }));
  await getOrCreateConfig();
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data: { examples: trimmed } });
  revalidateBotPages();
  return { ok: true };
}

/** Días para marcar "A recuperar" como vencido en el listado — ver panel "Estados". */
export async function updateFollowUpStaleDays(days: number) {
  await requireUser();
  const clamped = Math.max(1, Math.min(30, Math.round(days) || 1));
  await getOrCreateConfig();
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data: { followUpStaleDays: clamped } });
  revalidateBotPages();
}

export type LabelRulesPatch = Partial<{
  ruleQuoted: boolean;
  ruleToConfirm: boolean;
  ruleConfirmed: boolean;
  urgentHours: number;
  depositPercent: number | null;
}>;

/** Panel "Etiquetas": reglas automáticas del estado y de Urgente (v175). */
export async function updateLabelRules(patch: LabelRulesPatch) {
  await requireUser();
  const data: LabelRulesPatch = {};
  if (typeof patch.ruleQuoted === "boolean") data.ruleQuoted = patch.ruleQuoted;
  if (typeof patch.ruleToConfirm === "boolean") data.ruleToConfirm = patch.ruleToConfirm;
  if (typeof patch.ruleConfirmed === "boolean") data.ruleConfirmed = patch.ruleConfirmed;
  if (typeof patch.urgentHours === "number" && Number.isFinite(patch.urgentHours)) {
    data.urgentHours = Math.max(1, Math.min(72, Math.round(patch.urgentHours)));
  }
  if (patch.depositPercent === null) data.depositPercent = null;
  else if (typeof patch.depositPercent === "number" && Number.isFinite(patch.depositPercent)) {
    data.depositPercent = Math.max(1, Math.min(100, Math.round(patch.depositPercent)));
  }
  await getOrCreateConfig();
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data });
  revalidateBotPages();
  return {};
}

/** Pestaña "Bandeja": etiquetas con IA, palabras sensibles y tiempos de respuesta. */
export async function updateInboxSettings(patch: Partial<InboxSettings>) {
  const user = await requireUser();
  const config = await getOrCreateConfig();
  // El cierre automático cierra conversaciones de todo el equipo: solo lo prende o apaga un admin.
  const allowed = hasAdminAccess(user.role) ? patch : { ...patch, autoCloseInactive: config.autoCloseInactive };
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data: cleanInboxPatch(inboxSettings(config), allowed) });
  revalidateBotPages();
}

export async function updatePolicies(policies: { topic: string; text: string }[]) {
  await requireUser();
  const trimmed = policies.map((p) => ({ topic: p.topic.slice(0, 200), text: p.text.slice(0, 2000) }));
  await getOrCreateConfig();
  await prisma.whatsAppBotConfig.update({ where: { id: 1 }, data: { policies: trimmed } });
  revalidateBotPages();
}

export async function uploadBotDocument(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Elegí un archivo." };
  }
  try {
    await uploadDocument(file);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo subir el documento." };
  }
  revalidateBotPages();
  return { ok: true };
}

export async function deleteBotDocument(id: string) {
  await requireUser();
  const doc = await prisma.whatsAppBotDocument.findUnique({ where: { id } });
  if (!doc) return;
  await prisma.whatsAppBotDocument.delete({ where: { id } });
  revalidateBotPages();
}

/** Agrega un par pregunta/respuesta a los Ejemplos del bot. Lleno, no agrega (antes pisaba el último sin avisar). */
async function pushExample(question: string, answer: string): Promise<ActionState> {
  const config = await getOrCreateConfig();
  const examples = config.examples as BotExample[];
  if (examples.length >= MAX_BOT_EXAMPLES) return { error: EXAMPLES_FULL };
  await prisma.whatsAppBotConfig.update({
    where: { id: 1 },
    data: { examples: [...examples, { question: question.slice(0, 500), answer: answer.slice(0, 500) }] },
  });
  return { ok: true };
}

/**
 * Revisión de un caso derivado (pestaña Calidad): marca la escalación
 * resuelta y, opcionalmente, guarda "cómo debería haber respondido" el bot.
 * Si `addAsExample` viene true (requiere `correctAnswer` y que el caso tenga
 * `clientMessage`), ese par se agrega directo a los Ejemplos del bot — así el
 * caso real se convierte en entrenamiento sin pasos manuales aparte.
 */
export async function resolveEscalation(input: {
  escalationId: string;
  correctAnswer?: string;
  addAsExample?: boolean;
}): Promise<ActionState> {
  const user = await requireUser();
  const escalation = await prisma.whatsAppBotEscalation.findUnique({ where: { id: input.escalationId } });
  if (!escalation) return { error: "El caso ya no existe." };

  const correctAnswer = input.correctAnswer?.trim() || null;
  const addAsExample = Boolean(input.addAsExample && correctAnswer && escalation.clientMessage);
  // Lleno: avisar antes de marcar el caso resuelto, para no perder la respuesta escrita.
  if (addAsExample && ((await getOrCreateConfig()).examples as BotExample[]).length >= MAX_BOT_EXAMPLES) {
    return { error: EXAMPLES_FULL };
  }

  await prisma.whatsAppBotEscalation.update({
    where: { id: input.escalationId },
    data: {
      resolvedAt: new Date(),
      resolvedById: user.id,
      resolvedByName: displayName(user),
      correctAnswer,
      addedAsExample: addAsExample || escalation.addedAsExample,
    },
  });

  if (addAsExample) {
    const pushed = await pushExample(escalation.clientMessage!, correctAnswer!);
    if (pushed.error) return pushed;
  }

  revalidateBotPages();
  return { ok: true };
}

/**
 * Playground (pestaña Probar): marca una respuesta de prueba como buena, o
 * corregida, y la guarda como Ejemplo — mismo mecanismo que "agregar como
 * ejemplo" de la pestaña Calidad (`resolveEscalation`), aplicado acá a
 * cualquier respuesta de prueba, no solo a las que terminaron escaladas.
 */
export async function addPlaygroundExample(question: string, answer: string): Promise<ActionState> {
  await requireUser();
  const q = question.trim();
  const a = answer.trim();
  if (!q || !a) return { error: "Falta la pregunta o la respuesta." };
  const pushed = await pushExample(q, a);
  if (pushed.error) return pushed;
  revalidateBotPages();
  return { ok: true };
}

/** Turno del simulador: el adjunto viaja ya leído (ver `analyzePlaygroundAttachment`). */
export type PlaygroundTurn = TranscriptTurn & { media?: TurnMedia };

export type PlaygroundAttachmentResult = {
  error?: string;
  media?: TurnMedia;
  /** Lo que haría en un chat real, sin hacerlo: nota interna y etiquetas. */
  note?: string | null;
  labels?: string[];
};

/**
 * Simulador: lee una foto o un PDF con el mismo análisis que los adjuntos
 * reales y, si es un comprobante, lo compara contra un total simulado. No
 * guarda nada ni toca ninguna reserva: devuelve lo que pasaría.
 */
export async function analyzePlaygroundAttachment(formData: FormData): Promise<PlaygroundAttachmentResult> {
  await requireUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Elegí una foto o un PDF." };
  const model = formData.get("model");
  const total = Number(formData.get("total"));
  const caption = String(formData.get("caption") ?? "").trim() || null;
  const mime = file.type || "application/octet-stream";
  const kind = mime.startsWith("image/") ? "image" : "document";
  const [config, accounts] = await Promise.all([getOrCreateConfig(), ownAccounts()]);
  const analysis = await readAttachment(
    Buffer.from(await file.arrayBuffer()),
    mime,
    caption,
    typeof model === "string" && isBotModelId(model) ? model : undefined,
  );
  if (isReceipt(analysis)) {
    const expectation = Number.isFinite(total) && total > 0 ? { total, balance: total, depositPercent: config.depositPercent } : null;
    analysis.check = compareReceipt(analysis.receipt, { expectation, accounts, sentAt: new Date() });
  }
  const receipt = isReceipt(analysis);
  return {
    media: { kind, mimeType: mime, fileName: file.name || null, analysis },
    note: receipt ? receiptNoteText(analysis.receipt, analysis.check) : null,
    labels: receipt
      ? [
          ...(config.ruleToConfirm ? ["Estado: A confirmar"] : []),
          "Tema: Comprobante",
          "Alerta: Hacer seguimiento",
          `Alerta: Urgente si el retiro es en menos de ${config.urgentHours} h`,
        ]
      : [],
  };
}

export type PlaygroundResult = {
  reply?: string;
  escalate?: boolean;
  escalateReason?: string | null;
  outcome?: "none" | "client_accepted" | "awaiting_client";
  /** Para comparar costo y demora (v171): tokens de todos los llamados, segundos y ejemplos usados. */
  usage?: BotUsage;
  seconds?: number;
  examplesUsed?: string[];
  examplesTotal?: number;
  /** Respuesta directa al comprobante, sin pasar por el modelo (v179). */
  direct?: boolean;
  /** A qué estado pasaría el chat con esta respuesta (reglas Cotizado y A confirmar), si no estaba puesto a mano. */
  statusPreview?: string | null;
  error?: string;
};

/**
 * Playground: corre `generateBotReply` con la config YA GUARDADA (personalidad,
 * seguridad, ejemplos, documentos) contra una transcripción armada en el
 * frontend. No persiste ni manda nada real por WhatsApp.
 * `modelOverride` prueba otro modelo de la lista sin cambiar el guardado.
 */
export async function testBotPlayground(
  turns: PlaygroundTurn[],
  modelOverride?: string,
  examplesMode: "relevant" | "all" = "relevant",
): Promise<PlaygroundResult> {
  await requireUser();
  // Los adjuntos se cuentan igual que en producción (v175): lo leído y, si el
  // comprobante todavía no se contestó, la respuesta sugerida.
  const now = new Date();
  const transcript: TranscriptTurn[] = turns.map((t, i) =>
    t.role === "user" && t.media
      ? {
          role: "user",
          content: clientTurnText(
            { body: t.content, media: t.media },
            { suggestReply: !turns.slice(i + 1).some((n) => n.role === "assistant"), now },
          ),
        }
      : { role: t.role, content: t.content },
  );
  const [config, knowledgeBlock, conditions, priceList, templateContext] = await Promise.all([
    getOrCreateConfig(),
    buildKnowledgeBlock(),
    getBotGeneralConditions(),
    getBotPriceList(),
    getTemplateContext(),
  ]);

  // `check_availability` es dato de negocio real, no sensible — se ejercita
  // de verdad en la prueba. `get_my_reservations` no tiene un teléfono/
  // conversación real detrás en el playground, así que devuelve vacío (el
  // modelo lo interpreta igual que un cliente sin reservas registradas).
  // El link de reserva se crea de verdad (bloquea el auto en Andes, marcado
  // "prueba") para poder probar el flujo entero; no sale ningún mensaje.
  const tools: BotTools = {
    checkAvailability: (i) => checkAvailability(i),
    getMyReservations: async () => [],
    createBookingLink: (i) => createBookingLink(i, { conversationId: null, isTest: true }),
  };

  // Un comprobante solo: el texto aprobado, sin modelo, igual que en un chat real (v179).
  const lastAssistant = turns.map((t) => t.role).lastIndexOf("assistant");
  const receiptReply = directReceiptReply(
    turns.slice(lastAssistant + 1).map((t) => ({ body: t.content, media: t.media })),
    { escalationWords: config.escalationWords as string[], now },
  );
  if (receiptReply) return { reply: receiptReply, escalate: false, outcome: "none", direct: true, statusPreview: null };

  // Mismas variables que el bot real (v194): `{{pack_km:auto}}`… con los valores de hoy.
  const filled = fillBotTexts(
    { policies: config.policies as { topic: string; text: string }[], examples: config.examples as BotExample[] },
    templateContext,
  );
  logBotVariableMisses(filled.missing, "Probar");
  const examples = filled.examples;
  const startedAt = Date.now();
  try {
    const result = await generateBotReply({
      config: {
        prompt: config.prompt,
        blockedWords: config.blockedWords as string[],
        escalationWords: config.escalationWords as string[],
        examples,
        // El Playground puede probar otro modelo de la lista sin tocar el guardado.
        model: modelOverride && isBotModelId(modelOverride) ? modelOverride : config.model,
      },
      knowledgeBlock,
      conditions,
      priceList,
      policies: filled.policies,
      contextLine: `Este es un mensaje de prueba desde el panel de Configuración — no es un cliente real. ${todayContextLine()}`,
      transcript,
      tools,
      examplesMode: examplesMode === "all" ? "all" : "relevant",
      bookingLinkMinutes: config.bookingLinkMinutes,
      recordUsage: (model, usage) => recordLlmUsage("whatsapp_playground", model, usage),
    });
    // Mismas reglas que en un chat real: el precio enviado lo marca Cotizado
    // (send.ts) y el link o "cliente aceptó" lo pasan a A confirmar (respond.ts).
    const toConfirm = config.ruleToConfirm && (result.outcome === "client_accepted" || result.bookingLinkCreated);
    const quoted = config.ruleQuoted && mentionsPrice(result.reply);
    return {
      reply: result.reply,
      escalate: result.escalate,
      escalateReason: result.escalateReason,
      statusPreview: result.escalate ? null : toConfirm ? "A confirmar" : quoted ? "Cotizado" : null,
      outcome: result.outcome,
      usage: result.usage,
      seconds: Math.round((Date.now() - startedAt) / 100) / 10,
      examplesUsed: result.examplesUsed,
      examplesTotal: examples.length,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo generar la respuesta." };
  }
}
