/**
 * ¿El bot contesta en esta conversación? Reglas puras (sin `server-only`) para
 * poder testearlas; `maybeRespondWithBot` junta los datos.
 *
 * - Delegado a mano ("Bot a cargo", v185): contesta siempre, aunque el bot
 *   esté apagado para toda la cuenta, fuera de horario y aunque haya escrito
 *   una persona (decisión del dueño). Solo lo frena `botEnabled` en false.
 * - Chat interno (Equipo o Proveedor a mano, v231): no contesta nunca, salvo
 *   delegado.
 * - Teléfono de entrenamiento: ignora el horario y `onlyNewConversations`.
 * - El resto: bot prendido, en horario y, con `onlyNewConversations`, sin
 *   ninguna respuesta humana en el chat.
 */
export type BotGate = {
  globalEnabled: boolean;
  botEnabled: boolean;
  delegated: boolean;
  internal: boolean;
  trainingPhone: boolean;
  withinSchedule: boolean;
  onlyNewConversations: boolean;
};

export type BotGateResult = "reply" | "check_human" | "skip";

/** "check_human": contesta solo si nadie del equipo escribió en el chat (lo consulta quien llama). */
export function botGate(g: BotGate): BotGateResult {
  if (!g.botEnabled) return "skip";
  if (g.delegated) return "reply";
  if (g.internal || !g.globalEnabled) return "skip";
  if (g.trainingPhone) return "reply";
  if (!g.withinSchedule) return "skip";
  return g.onlyNewConversations ? "check_human" : "reply";
}
