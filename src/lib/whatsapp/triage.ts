/**
 * Reglas puras del inbox de WhatsApp. Sin `server-only`: las usan el listado
 * (cliente), las consultas y los tests.
 */

type Marks = { markedUnreadAt?: Date | null; lastReadAt: Date | null; lastOutboundAt: Date | null };

/** "Marcar como no leído" a mano: vale hasta que alguien abre el hilo o contesta. */
export function isMarkedUnread(c: Marks): boolean {
  if (!c.markedUnreadAt) return false;
  const at = c.markedUnreadAt.getTime();
  return !(c.lastReadAt && c.lastReadAt.getTime() >= at) && !(c.lastOutboundAt && c.lastOutboundAt.getTime() >= at);
}
